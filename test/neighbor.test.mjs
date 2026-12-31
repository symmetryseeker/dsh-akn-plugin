import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prepareNeighborReview} from '../dist/client.js'

const key=n=>'sha256:'+String(n).padStart(64,'0')
const scope=key(0),revision=key(6),task=key(7)
const plan={scope,revision,origins:[1,2,3,4,5].map(key)}
const query=values=>({scope,revision,task,kind:'common',
  votes:values.map((answer,source)=>({answer,source,prompt:0}))})
const history=xs=>({scope,revision,task,neighbors:xs.map((answer,i)=>({answer,group:key(10+i)}))})
const check=(_,a)=>a===0?'refuted':a===3?'unknown':'possible'
const run=(xs,ys)=>prepareNeighborReview(plan,check,()=>history(ys)).decide(scope,query(xs))
const strong=[2,1,2,1,2,2,2]

test('one supported peer may change a feasible answer, weak support leaves it alone',()=>{
  const d=run([1,1,2],strong)
  assert.deepEqual([d.chosen,d.hard.chosen,d.reason],[2,0,'corroborated'])
  const w=run([1,1,2],[1,2,1,2,1,2,2])
  assert.deepEqual([w.loose,w.chosen],[2,0])
  assert.equal(run([1,1,2],strong.slice(0,6)).chosen,0)
  assert.equal(run([1,1,2],Array(5).fill(2)).chosen,0)
})
test('advice never writes a missing, refuted or unverified answer',()=>{
  assert.equal(run([1,1,1],strong).chosen,0)
  assert.equal(run([0,0,2],Array(7).fill(0)).chosen,2)
  assert.equal(run([3,1,2],strong).chosen,0)
})
test('local history is isolated by task, scope, revision and group',()=>{
  for(const mod of [{task:key(22)},{scope:key(22)},{revision:key(22)},
    {neighbors:Array(7).fill(history(strong).neighbors[0])}]) {
    const p=prepareNeighborReview(plan,check,()=>({...history(strong),...mod}))
    assert.throws(()=>p.decide(scope,query([1,1,2])))
    assert.throws(()=>p.decide(scope,query([1,1,2])),/Closed/)
  }
  const p=prepareNeighborReview(plan,check,()=>{p.retire();return history(strong)})
  assert.throws(()=>p.decide(scope,query([1,1,2])),/Inactive/)
})
