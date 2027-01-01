import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rankTrajectoryWindow as rank } from '../dist/client.js'

function panel() {
  const domain=0, task=11, receiver=2
  const history=[9,1,2].map((wins,source)=>({wins,source,attempts:10,domain}))
  const rows=[2,2,0,1].map((source,i)=>({source,trial:i,domain,task,
    normal:true,toolError:false,actions:i===2?[1,2]:[1]}))
  return {domain,task,receiver,history,rows}
}

test('one new peer action wins only with domain feedback, local ties favor the lower trial',()=>{
  const p=panel()
  assert.deepEqual(rank(p),{selected:2,restricted:0,fixed:0,peer:true,novel:true})
  p.rows[2].actions.push(2,2,2)
  assert.equal(rank(p).selected,2)
  p.rows[2].actions=[1]
  assert.equal(rank(p).peer,true)
  assert.equal(rank(p).novel,false)
})

test('an error or an abnormal termination can veto a high-history choice',()=>{
  const p=panel()
  p.rows[2].toolError=true
  assert.equal(rank(p).selected,0)
  for(const x of p.rows) x.normal=false
  p.rows[2].normal=true
  assert.equal(rank(p).selected,2)
  assert.equal(rank(p).restricted,0)
})

test('private windows, empty sets and deterministic trial ties',()=>{
  const p=panel()
  p.history=p.history.slice(2)
  p.rows.reverse()
  for(const x of p.rows) { x.source=2; x.actions=[] }
  assert.deepEqual(rank(p),{selected:3,restricted:3,fixed:3,peer:false,novel:false})
  p.rows[3].actions=[1]
  assert.equal(rank(p).selected,2)
})

test('reject leaking outcomes, missing attempts, mixed tasks and duplicated evidence',()=>{
  for(const mutate of [
    p=>p.rows[1].reward=1, p=>p.rows[0].task++, p=>p.rows[1].domain++,
    p=>p.history[0].domain++, p=>p.history[0].wins=11, p=>p.history[1].attempts=0,
    p=>p.history[1].source=0, p=>p.rows[1].trial=0, p=>p.rows[3].source=0,
    p=>p.rows[2].actions=['tool'], p=>p.rows.pop(), p=>p.receiver=9,
  ]){
    const data=panel()
    mutate(data)
    assert.throws(()=>rank(data))
  }
})
