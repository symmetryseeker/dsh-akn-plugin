import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prepareTierReview} from '../dist/client.js'

const id=x=>'sha256:'+String(x).padStart(64,'0')
const scope=id(0),item=id(99),slots=[0,1,2,3,4]
const row=(k,gold,always=false)=>({topic:0,group:id(k),matrix:slots.map(i=>
  [0,1,2].map(()=>{const label=Number(i>0&&(always||gold))
    return {label,hit:label===Number(gold),surprise:0}}))})
function setup(n,always=false) {
  const gold=Array.from({length:n},(_,k)=>k%4!==0)
  const plan={scope,origins:slots.map(i=>id(1+i)),train:[row(6,true)],
    gate:gold.map((x,k)=>row(10+k,x,always)),schedule:[{item,topic:0,group:id(89)}]}
  return {plan,gold}
}
const req={scope,item,receiver:0,trial:0,first:{label:0,surprise:0}}

test('tier evidence counts one comment even when all three prompt trials agree',()=>{
  for (const [n,cap,pair] of [[9,0,[0,0]],[10,1,[0,1]],[19,1,[0,1]],[20,2,[1,2]]]) {
    const {plan,gold}=setup(n)
    const p=prepareTierReview(plan,gold)
    const d=p.next(scope,req)
    assert.equal(p.support[0],n)
    assert.equal(d.cap,cap)
    assert.deepEqual(d.T,pair)
    assert.deepEqual(d.B,cap===2?d.N:d.V)
    assert.ok(Object.isFrozen(p.caps)&&Object.isFrozen(d.T))
  }
})

test('a positive pooled result cannot override observed harm to the negative class',()=>{
  const {plan,gold}=setup(40,true)
  const d=prepareTierReview(plan,gold).next(scope,req)
  assert.deepEqual(d.A,[1,2])
  assert.equal(d.cap,1)
  assert.deepEqual(d.T,[0,1])
})

test('no support, duplicate comments, invalid history and leaked outcomes fail closed',()=>{
  const {plan,gold}=setup(20)
  assert.equal(prepareTierReview(plan,gold).next(scope,{...req,first:{label:2,surprise:300000}}).cap,0)
  const p=prepareTierReview(plan,gold)
  assert.throws(()=>p.next(scope,{...req,gold:true}))
  assert.throws(()=>p.next(scope,req))
  const q=prepareTierReview(plan,gold)
  q.retire()
  assert.throws(()=>q.next(scope,req))
  assert.throws(()=>prepareTierReview(plan,gold.slice(1)))
  assert.throws(()=>prepareTierReview(plan,gold.map(x=>!x)))
  plan.gate[2].group=plan.gate[1].group
  assert.throws(()=>prepareTierReview(plan,gold))
})
