import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prepareViewReview} from '../dist/client.js'

const key=n=>'sha256:'+String(n).padStart(64,'0')
const tag={scope:key(0),task:key(1),revision:key(2),classes:key(3)}
const active=()=>({...tag,item:key(4)})
const plan={...tag,size:2,channels:[2,3,3].map((weight,i)=>({weight,origin:key(i+5),method:i}))}
const vote=(origin,method,units)=>({...active(),origin,method,units})
const local=vote(key(5),0,[4096,0])
const read=(o,m)=>vote(o,m,[0,4096])
test('two reliable views can overrule a local answer while a weak margin preserves it',()=>{
  const p=prepareViewReview(plan)
  const result=p.decide(local,active,read)
  assert.equal(result.answer,1)
  assert.deepEqual(result.units,[8192,24576])
  assert.throws(()=>p.decide(local,active,read))
  const q=prepareViewReview(plan)
  assert.equal(q.decide(local,active,(o,m)=>vote(o,m,[1200,2896])).answer,0)
})
test('do not accept repeated origins, incompatible classes or malformed probability messages',()=>{
  assert.throws(()=>prepareViewReview({...plan,channels:Array(3).fill(plan.channels[0])}))
  for(const patch of [{item:key(19)},{classes:key(18)},{method:0},{units:[3,4]},
    {origin:key(5)},{units:[0,0,4096]},{units:[0,4096],grade:1}]) {
    const p=prepareViewReview(plan)
    assert.throws(()=>p.decide(local,active,(o,m)=>({...read(o,m),...patch})))
    assert.throws(()=>p.decide(local,active,read))
  }
})
test('a revoked view stops remaining reads and never releases a partial decision',()=>{
  const p=prepareViewReview(plan)
  let calls=0
  assert.throws(()=>p.decide(local,active,(o,m)=>{p.retire();calls++;return read(o,m)}))
  assert.equal(calls,1)
  assert.throws(()=>p.decide(local,active,read))
})
