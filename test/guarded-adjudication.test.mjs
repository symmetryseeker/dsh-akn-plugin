import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prepareGuardedAdjudication as prepare} from '../dist/client.js'

const id=n=>'sha256:'+String(n).padStart(64,'0')
const tag={scope:id(1),revision:id(2),item:id(3)}
const plan={...tag,owner:id(4),peer:id(5),detail:'ballot'}
const active=()=>tag
const local=votes=>({...tag,source:plan.owner,kind:'ballot',votes})
const peer=votes=>({...local(votes),source:plan.peer})
const run=(v,w)=>prepare(plan)(local(v),active,()=>peer(w))

test('a unique lead remains private, including a sole valid candidate',()=>{
  for(const values of [[0,2,0,0],[0,2,2,3],[0,2,2,2]]) {
    const decide=prepare(plan)
    const r=decide(local(values),active,()=>assert.fail('forbidden read'))
    assert.deepEqual(r,{position:1,answer:2,reason:'unique',readSlots:0,changed:false})
    assert.throws(()=>decide(local(values),active,()=>peer(values)))
  }
})

test('peers separate tied candidates but cannot import a third or replace a local receipt',()=>{
  assert.equal(run([1,2,2,1],[3,3,3,3]).answer,1)
  assert.equal(run([1,2,2,1],[2,1,0,0]).answer,1)
  assert.deepEqual(run([1,2,2,1],[3,3,3,2]),
    {position:1,answer:2,reason:'tie',readSlots:4,changed:true})
  const report={...tag,source:plan.peer,kind:'summary',slot:0,answer:3}
  const r=prepare({...plan,detail:'summary'})(local([1,2,2,1]),active,()=>report)
  assert.equal(r.answer,1)
  assert.equal(r.readSlots,1)
  assert.equal(run([0,0,0,0],[0,3,3,2]).position,5)
  assert.equal(run([0,0,0,0],[0,0,0,0]).position,null)
})

test('reject stale or substituted evidence, excess disclosure, revoked access and reentrancy',()=>{
  assert.throws(()=>prepare({...plan,peer:plan.owner}))
  const q=local([1,1,2,2])
  for(const extra of [{source:plan.owner},{item:id(9)},{revision:id(9)},{scope:id(9)},{votes:[9,0,0,13]},{label:1}])
    assert.throws(()=>prepare(plan)(q,active,()=>({...peer(q.votes),...extra})))
  assert.throws(()=>prepare({...plan,detail:'summary'})(q,active,()=>peer(q.votes)))
  let live=true
  const decide=prepare(plan)
  assert.throws(()=>decide(q,()=>live?tag:null,()=>{live=false;return peer(q.votes)}))
  assert.throws(()=>decide(q,active,()=>peer(q.votes)))
  const once=prepare(plan)
  assert.throws(()=>once(q,active,()=>once(q,active,()=>peer(q.votes))))
})

test('all 6561 two-answer and missing combinations match an eager 5 to 1 vote by position',()=>{
  for(let i=0;i<3**8;i++) {
    const v=Array.from({length:8},(_,j)=>Math.floor(i/3**j)%3)
    const weight=[0,0,0]
    v.forEach((a,j)=>{if(a) weight[a]+=j<4?5:1})
    const k=v.findIndex(a=>a&&weight[a]===Math.max(...weight))
    assert.equal(run(v.slice(0,4),v.slice(4)).position,k<0?null:k)
  }
})
