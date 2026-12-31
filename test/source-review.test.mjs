import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prepareSourceReview} from '../dist/client.js'

const id=x=>'sha256:'+String(x).padStart(64,'0')
const scope=id(0),topic=0,entity=id(99),task=id(98)
const slots=[0,1,2,3,4]
const vote=source=>({source,label:source<2?0:source,surprise:source<2?1000000:8000000})
const plan=()=>({scope,origins:slots.map(i=>id(i+1)),
  fit:Array.from({length:50},(_,i)=>({entity:id(i+10),topic,
    matrix:slots.map(k=>slots.map(()=>({...vote(k),hit:k<2})))})),schedule:[{entity,task,topic}]})
const packet=step=>({scope,task,entity,topic,step,answers:slots.map(i=>vote(step<5?step:i))})

test('separate private and shared evidence with an explicit keep action for each receiver',()=>{
  const p=prepareSourceReview(plan())
  for (let step=0;step<10;step++) {
    const x=p.next(scope,packet(step))
    assert.ok(Object.isFrozen(x.decisions[0].priority))
    if (step<5) assert.deepEqual(x.decisions.map(d=>d.selected),slots)
    else {
      assert.equal(x.common,0)
      assert.deepEqual(x.decisions.map(d=>d.selected),[0,1,0,0,0])
      assert.ok(x.decisions[2].priority[0]>0 && x.decisions[0].priority[2]<0)
    }
  }
  assert.throws(()=>p.next(scope,packet(0)))
})

test('positive claims cannot be manufactured by replaying one label from every source',()=>{
  const p=prepareSourceReview(plan())
  for (let step=0;step<5;step++) p.next(scope,packet(step))
  const r=packet(5)
  for (const a of r.answers) a.label=7
  const {decisions}=p.next(scope,r)
  for (const [i,x] of decisions.entries()) {
    assert.equal(x.selected,i)
    assert.deepEqual(x.priority,[0,0,0,0,0])
  }
})

test('crossed cohorts, answer labels, grades, misbound panels and revoked scopes fail closed',()=>{
  for (const mutate of [
    p=>p.origins.fill(id(2)),p=>p.fit[1].entity=id(10),p=>p.schedule[0].entity=id(10),
    p=>p.schedule[0].topic=1,p=>p.fit[0].matrix[2][1].hit=true,p=>p.fit[0].matrix[1][1].source=0,
  ]) {
    const data=plan()
    mutate(data)
    assert.throws(()=>prepareSourceReview(data))
  }
  for (const mutate of [r=>r.task=id(8),r=>r.entity=id(9),r=>r.scope=id(1),
    r=>r.step=1,r=>r.answers[2].source=2,r=>r.answers[2].hit=false,r=>r.answers[1].surprise=-1,
    r=>r.answers.pop(),r=>r.answers[2].label=25]) {
    const p=prepareSourceReview(plan()),r=packet(0)
    mutate(r)
    assert.throws(()=>p.next(scope,r))
    assert.throws(()=>p.next(scope,packet(0)))
  }
  const p=prepareSourceReview(plan())
  assert.throws(()=>p.next(null,packet(0)))
  assert.throws(()=>p.next(scope,packet(0)))
  const q=prepareSourceReview(plan())
  q.retire()
  assert.throws(()=>q.next(scope,packet(0)))
})
