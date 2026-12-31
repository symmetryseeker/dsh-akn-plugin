import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prepareProbeFrontier} from '../dist/client.js'

const id=i=>'sha256:'+String(i).padStart(64,'0')
const scope=id(0)
const plan=(method='frontier')=>({
  scope,method,origins:[1,2,3,4,5].map(id),sources:[1,0,0,0,0],fit:[id(6)],
  prior:Array.from({length:8},(_,j)=>({
    cluster:id(10+j),values:[-1,100,0,-200,j%2?600:-300],
  })),
  schedule:Array.from({length:22},(_,j)=>({cluster:id(20+j),size:1})),budget:6,
})
const event=(tick,receipt=null)=>({scope,tick,cluster:id(20+tick),receipt})
const reply=({receiver,source,cluster,size},value)=>({scope,receiver,source,cluster,size,value})
const lower=xs=>{
  const mean=xs.reduce((a,b)=>a+b,0)/xs.length
  const variance=xs.reduce((a,b)=>a+(b-mean)**2,0)/(xs.length-1)
  return mean-1.645*Math.sqrt(variance/xs.length)
}

test('concave envelope contains every integer completion and both extrema are tight',()=>{
  const input=plan()
  const policy=prepareProbeFrontier(input)
  for (const [i,s] of policy.initial.entries()) {
    const history=input.prior.map(x=>x.values[i])
    let min=Infinity,max=-Infinity
    for (let x=-1500;x<=1000;x++) {
      const v=lower([...history,x])
      assert.ok(v>=s.min-1e-8 && v<=s.max+1e-8)
      min=Math.min(min,v)
      max=Math.max(max,v)
    }
    assert.ok(Math.abs(min-s.min)<1e-8 && Math.abs(max-s.max)<0.001)
  }
  assert.equal(policy.initial[0].movable,false)
  assert.equal(policy.initial[1].movable,true)
  assert.equal(policy.initial[2].movable,false)
})

test('rotation binds one directed pair and updates only after three ticks',()=>{
  const p=prepareProbeFrontier(plan('rotate'))
  assert.equal(p.reserved,6)
  const pending=new Map(),receivers=[]
  for(let i=0;i<22;i++){
    const {current,probe}=p.next(scope,event(i,pending.get(i)??null))
    if (probe) {
      receivers.push(probe.receiver)
      pending.set(probe.tick,reply(probe,-1500))
    }
    if(i<3) assert.deepEqual(current,p.initial)
    if(i===3) {
      assert.equal(current[0].n,9)
      assert.equal(current[1].n,8)
    }
  }
  assert.deepEqual(receivers,[0,1,2,3,4,0])
  assert.throws(()=>p.next(scope,event(22)))
})

test('invalid cohorts, stale generations, timing, leakage and crossed receipts fail closed',()=>{
  for (const patch of [{fit:[id(20)]},{budget:5},{sources:[0,1,2,3,4]},
    {origins:[1,1,2,3,4].map(id)},{prior:[]}])
    assert.throws(()=>prepareProbeFrontier({...plan(),...patch}))
  for (const patch of [{source:4},{receiver:3},{cluster:id(5)},{size:2},{scope:id(2)},
    {value:1001},{value:NaN},{label:1},null]) {
    const policy=prepareProbeFrontier(plan('rotate'))
    const {probe}=policy.next(scope,event(0))
    policy.next(scope,event(1))
    policy.next(scope,event(2))
    assert.throws(()=>policy.next(scope,event(3,patch?{...reply(probe,0),...patch}:null)))
    assert.throws(()=>policy.next(scope,event(3,reply(probe,0))))
  }
  const early=prepareProbeFrontier(plan())
  const {probe}=early.next(scope,event(0))
  assert.throws(()=>early.next(scope,event(1,reply(probe,0))))
  const cancelled=prepareProbeFrontier(plan())
  assert.throws(()=>cancelled.next(null,event(0)))
  assert.throws(()=>cancelled.next(scope,event(0)))
  const p=prepareProbeFrontier(plan())
  p.retire()
  assert.throws(()=>p.next(scope,event(0)))
})
