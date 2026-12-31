import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prepareReferral} from '../dist/client.js'

const key=n=>'sha256:'+String(n).padStart(64,'0')
const scope=key(0),revision=key(1),task=key(2)
const state=()=>({scope,revision,task})
const query={...state(),first:1,unknown:3,unknownVotes:10,advice:3}
const plan={scope,revision,origins:[3,4,5,6,7].map(key),receiver:0,peers:[2,1]}
const open=(score=49)=>prepareReferral({...plan,cells:Array(4).fill([0,8,8,0,score])})
const read=(source,trial)=>({...state(),source,trial,answer:2})
test('a ten unit tie spends nothing, even if both peers would agree',()=>{
  const a=open(48).decide(scope,query)
  assert.equal(a.request,false)
  assert.equal(a.finish(state,()=>assert.fail()),3)
  assert.throws(()=>a.finish(state,read),/Closed/)
})
test('a referral commits to the historical roster before both reads',()=>{
  const a=open().decide(scope,query)
  const seen=[]
  assert.equal(a.finish(state,(s,t)=>{seen.push([s,t]);return read(s,t)}),2)
  assert.deepEqual(seen,[[2,1],[1,2]])
  assert.throws(()=>a.finish(state,read))
})
test('referral fails closed on revoked access, alias, stale task and wrong receipt',()=>{
  const gate=open(),q=gate.decide(scope,query)
  let n=0
  assert.throws(()=>q.finish(state,(s,t)=>{n++;gate.retire();return read(s,t)}))
  assert.equal(n,1)
  assert.throws(()=>open().decide(scope,{...query,advice:2}))
  assert.throws(()=>open().decide(scope,query).finish(()=>null,read))
  for (const patch of [{source:3},{trial:2},{task:key(9)},{revision:key(9)}])
    assert.throws(()=>open().decide(scope,query).finish(state,(s,t)=>({...read(s,t),...patch})))
  assert.throws(()=>prepareReferral({...plan,peers:[0,3],cells:Array(4).fill([1,1,1,1,1])}))
})
