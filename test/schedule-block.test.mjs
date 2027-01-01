import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prepareBlockMemory,prepareScheduleAudit} from '../dist/client.js'

const scope='study-revision'
const target={scope,task:'target',features:Array(8).fill(0)}
const card=i=>({...target,task:'task'+i,rank:i,source:i%4,initial:100,
  early:[100,90,110],terminal:[99,98,...Array(25).fill(101)]})

test('joint repair can only select locally regenerated edits and keeps the old state',()=>{
  const a=prepareScheduleAudit({routes:[[0,1],[1,0]],times:[[3,2],[4,1]]})
  const raw={scope:a.scope,source:2,attempt:0,order:[[0,1],[0,1]]}
  const d=a.beginBlockRepair(raw)
  raw.order[1].reverse()
  assert.deepEqual(d.features,[20,20,500,600,250,1000,400,400])
  for(const mode of ['A','I','R']){
    const t=d.advance(mode)
    assert.equal(t.status,'applied')
    assert.equal(t.draft.makespan,6)
    assert.equal(t.candidates,1)
    assert.deepEqual(t.draft.order(),[[0,1],[1,0]])
    assert.throws(()=>t.edits[0].jobs.reverse())
    t.draft.order()[1].reverse()
    assert.equal(d.makespan,10)
    assert.deepEqual(d.order()[1],[0,1])
  }
  assert.throws(()=>d.advance({machine:1,start:0,jobs:[1,0]}))
  assert.throws(()=>a.beginBlockRepair({...raw,scope:'earlier'}))
  assert.throws(()=>a.beginBlockRepair({...raw,order:[[1,0],[0,1]]}))
})

test('an inverse move waits a turn, and an empty opportunity never fabricates gain',()=>{
  const a=prepareScheduleAudit({routes:[[0],[0]],times:[[4],[1]]})
  const d=a.beginBlockRepair({scope:a.scope,source:0,attempt:0,order:[[0,1]]})
  const first=d.advance('R').draft
  assert.equal(first.makespan,5)
  const idle=first.advance('I')
  assert.equal(idle.status,'idle')
  assert.equal(idle.edits.length,0)
  assert.deepEqual(idle.draft.order(),[[1,0]])
  assert.equal(idle.draft.advance('A').status,'applied')
})

test('terminal results can favor mixed workflows despite better short-term scores',()=>{
  const rows=Array.from({length:13},(_,i)=>card(i))
  rows[12].terminal[0]=1
  const policy=prepareBlockMemory(scope,rows.reverse())
  rows[0].terminal[0]=1000
  const choice=policy.select(target,'terminal')
  assert.equal(choice.index,1)
  assert.equal(choice.evidence.length,12)
  assert.equal(choice.evidence[0].rank,0)
  assert.equal(policy.select(target,'early').index,13)
  assert.equal(policy.select(target,'fixed').index,0)
  assert.throws(()=>choice.evidence.reverse())
  assert.equal(prepareBlockMemory(scope,[]).select(target,'terminal').index,null)
})

test('workflow evidence checks scope, task, rank, response size and label leakage',()=>{
  const a=card(0), b=card(1), p=prepareBlockMemory(scope,[a])
  assert.throws(()=>prepareBlockMemory(scope,[a,{...b,rank:0}]))
  assert.throws(()=>prepareBlockMemory(scope,[a,{...b,task:a.task}]))
  assert.throws(()=>prepareBlockMemory(scope,[{...b,terminal:[]}]))
  assert.throws(()=>prepareBlockMemory('different',[a]))
  assert.throws(()=>p.select({...target,task:a.task},'early'))
  assert.throws(()=>p.select({...target,initial:1},'terminal'))
  assert.throws(()=>p.select(target,'oracle'))
})

test('a nonadjacent insertion and a three-machine transaction are distinct local alternatives',()=>{
  const routes=[[1,2,0,3],[3,1,2,0],[0,2,1,3],[0,3,2,1],[0,1,2,3],[3,2,0,1]]
  const times=[[18,19,10,19],[11,8,18,13],[12,15,16,11],[12,17,11,9],[11,17,3,20],[17,3,1,7]]
  const order=[[4,2,5,3,1,0],[1,5,2,3,4,0],[5,2,3,1,4,0],[1,5,3,2,4,0]]
  const s=prepareScheduleAudit({routes,times})
  const initial={scope:s.scope,source:0,attempt:0,order}
  const d=s.beginBlockRepair(initial), i=d.advance('I'), r=d.advance('R')
  assert.deepEqual(i.edits,[{machine:1,start:3,jobs:[4,0,3],gain:19}])
  assert.deepEqual(r.edits.map(e=>e.machine),[1,3,0])
  const expected=[[4,2,3,5,1,0],[1,5,2,4,0,3],[5,2,3,1,4,0],[5,1,3,2,4,0]]
  assert.deepEqual(r.draft.order(),expected)
  assert.equal(r.draft.makespan,s.verify({...initial,order:expected}).makespan)
  assert.deepEqual(d.order(),order)
})
