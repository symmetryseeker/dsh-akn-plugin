import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prepareAdmittedReview} from '../dist/client.js'

const key=i=>'sha256:'+String(i).padStart(64,'0')
const tag={scope:key(1),task:key(2),classes:key(3),revision:key(4)}
const plan={...tag,size:2,channels:[6,1,1].map((weight,i)=>({weight,origin:key(i+5),method:i}))}
function args(j) {
  const active=()=>({...tag,item:key(100+j)})
  const read=(origin,method)=>({...active(),origin,method,units:method?[0,4096]:[4096,0]})
  return [read(key(5),0),active,read]
}
function start(n,receivers=6) {
  return prepareAdmittedReview(plan,{items:Array.from({length:n},(_,i)=>key(100+i)),receivers})
}
function replay(n,bad=0,receivers=6) {
  const r=start(n,receivers)
  for(let i=0;i<n;i++) r.observe(i<bad?1:0,...args(i))
  return [r.seal(),r.decide(...args(500))]
}
test('exact one-sided admission respects the family size, fallback and asymmetric utility',()=>{
  assert.deepEqual(replay(9)[0],{count:9,wins:9,losses:0,delta:13500,weighted:false})
  assert.equal(replay(9)[1].answer,1)
  assert.equal(replay(10)[1].answer,0)
  assert.equal(replay(6,0,1)[0].weighted,true)
  assert.deepEqual(replay(10,1)[0],{count:10,wins:9,losses:1,delta:12500,weighted:false})
  assert.equal(replay(30,1)[0].weighted,true)
  assert.equal(replay(30,25)[0].weighted,false)
})
test('admission cannot stop early, repeat, overlap deployment or change order',()=>{
  assert.throws(()=>prepareAdmittedReview(plan,{items:[key(0),key(0)],receivers:1}))
  assert.throws(()=>start(2).observe(0,...args(1)))
  assert.throws(()=>start(2).observe(-1,...args(0)))
  const r=start(1)
  assert.throws(()=>r.seal())
  assert.throws(()=>r.decide(...args(3)))
  r.observe(0,...args(0))
  r.seal()
  assert.throws(()=>r.seal())
  assert.throws(()=>r.observe(0,...args(0)))
  assert.throws(()=>r.decide(...args(0)))
  assert.throws(()=>r.decide(...args(1)))
})
test('equal fallback uses only authorized evidence and closes after withdrawal',()=>{
  const r=start(1)
  r.observe(1,...args(0))
  r.seal()
  const [local,active,read]=args(3)
  let calls=0
  const t=r.decide(local,active,(o,m)=>{calls++;return read(o,m)})
  assert.equal(calls,2)
  assert.equal(t.equal,t.answer)
  assert.throws(()=>r.decide(...args(3)))
  const q=start(1)
  assert.throws(()=>q.observe(0,local,()=>null,read))
  const s=start(1)
  s.observe(1,...args(0))
  s.seal()
  assert.throws(()=>s.decide(local,active,(o,m)=>{s.retire();return read(o,m)}))
  assert.throws(()=>s.decide(...args(6)))
  const u=start(1)
  u.observe(1,...args(0))
  u.seal()
  assert.throws(()=>u.decide(local,()=>({...active(),revision:key(9)}),read))
})
