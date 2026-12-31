import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prepareAnswerAdoption} from '../dist/client.js'

const id=i=>'sha256:'+String(i).padStart(64,'0')
const scope=id(0)
const origins=[1,2,3,4,5].map(id)
const item=(word,span)=>({words:[word],span,echo:false,unknown:false,supported:Number(span)})
const answers=good=>[item(0,!good),...Array.from({length:4},()=>item(1,good))]
const training=good=>({answers:answers(good),scores:good?[0,1000000,0,0,0]:[1000000,0,0,0,0]})
const plan=()=>({scope,origins,ranking:[{article:id(6),grades:[[800000,650000,620000,600000,500000]]}],
  calibration:Array.from({length:60},(_,i)=>({article:id(7+i),items:[training(!(i%2))]})),
  schedule:[0,1].map(i=>({article:id(100),task:id(101+i)}))})
const request=(i,good)=>({article:id(100),task:id(101+i),scope,origins,answers:answers(good)})

test('the same peer proposal can be accepted or vetoed without changing the read set',()=>{
  const p=prepareAnswerAdoption(plan())
  const a=p.decide(scope,request(0,true)),b=p.decide(scope,request(1,false))
  assert.equal(a.anchor,0)
  assert.equal(a.proposal,1)
  assert.equal(a.proposal,b.proposal)
  assert.equal(a.votes,b.votes)
  assert.equal(a.selected,1)
  assert.equal(b.selected,0)
  assert.ok(a.benefit>0 && b.benefit<0)
  assert.throws(()=>p.decide(scope,request(1,false)))
})

test('article weighting is invariant to duplicating its examples and no disagreements default to refusal',()=>{
  const a=plan(),b=plan()
  for (const g of a.calibration) g.items.push(g.items[0])
  assert.deepEqual(prepareAnswerAdoption(a).decide(scope,request(0,true)),
                   prepareAnswerAdoption(b).decide(scope,request(0,true)))
  b.calibration.forEach(g=>g.items[0].answers=Array(5).fill(item(0,true)))
  const p=prepareAnswerAdoption(b)
  assert.equal(p.summary.examples,0)
  const r=p.decide(scope,request(0,true))
  assert.equal(r.benefit,0)
  assert.equal(r.selected,r.anchor)
})

test('partitions, revision order, receipt contents and scope fail closed',()=>{
  const p=plan()
  for (const patch of [{origins:Array(5).fill(id(2))},{ranking:[{article:id(7),grades:[[0,1,1,1,1]]}]},
    {schedule:[p.schedule[0],p.schedule[0]]},{schedule:[{article:id(6),task:id(300)}]}])
    assert.throws(()=>prepareAnswerAdoption({...p,...patch}))
  for (const patch of [{scope:id(1)},{scores:[1,2,3,4,5]},{origins:origins.slice().reverse()},
    {task:id(102)},{article:id(105)},{answers:[]},{answers:Array(5).fill({...item(1,true),supported:2})}]) {
    const review=prepareAnswerAdoption(p)
    assert.throws(()=>review.decide(scope,{...request(0,true),...patch}))
    assert.throws(()=>review.decide(scope,request(0,true)))
  }
  const expired=prepareAnswerAdoption(p)
  assert.throws(()=>expired.decide(null,request(0,true)))
  assert.throws(()=>expired.decide(scope,request(0,true)))
  const retired=prepareAnswerAdoption(p)
  retired.retire()
  assert.throws(()=>retired.decide(scope,request(0,true)))
})
