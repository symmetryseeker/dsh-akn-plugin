import assert from 'node:assert/strict'
import {test} from 'node:test'
import {prepareProbeHorizon,probeReachability,prepareProbeFrontier} from '../dist/client.js'

const id=x=>'sha256:'+String(x).padStart(64,'0')
const scope=id(0)
const history=(n,base,values)=>Array.from({length:n},(_,i)=>({doc:id(base+i),values:values(i)}))
const plan=(method='horizon')=>({
  scope,method,origins:[1,2,3,4,5].map(id),sources:[1,0,0,0,0],
  fit:history(8,10,()=>[1000,-300,-500,0,0]),
  gate:history(8,20,()=>[-1,-300,-500,0,0]),
  schedule:Array.from({length:44},(_,i)=>({doc:id(i+30),size:1})),budget:11,
})
const packet=(tick,receipt=null)=>({tick,doc:id(tick+30),scope,receipt})
const reply=({doc,size,receiver,source},value)=>({doc,size,receiver,source,scope,value})
function lower(xs) {
  const n=xs.length,mu=xs.reduce((s,x)=>s+x,0)/n
  return mu-1.645*Math.sqrt(xs.reduce((s,x)=>s+(x-mu)**2,0)/(n*(n-1)))
}

test('multi-step envelope bounds mixed completions and agrees with the one-step selector',()=>{
  const p=plan()
  const {gate,...base}=p
  const old=prepareProbeFrontier({...base,method:'frontier',prior:p.gate.map(({doc,values})=>
    ({cluster:doc,values})),fit:p.fit.map(x=>x.doc),schedule:p.schedule.map(x=>({cluster:x.doc,size:x.size}))})
  assert.equal(old.initial.length,5)
  for (const xs of [[-5,-5],[0,0],[1000,1000],[-1500,1000,400],[200,300,100,200,10],Array(8).fill(-1)]) {
    for (const h of [1,2,3,4]) {
      const range=probeReachability(xs,h)
      let min=Infinity,max=-Infinity
      function enumerate(ys) {
        if (ys.length===h) {
          const v=lower([...xs,...ys])
          assert.ok(v>=range.min-1e-7 && v<=range.max+1e-7)
          min=Math.min(min,v);max=Math.max(max,v)
        } else for (const x of [-1500,-500,-1,0,500,1000]) enumerate([...ys,x])
      }
      enumerate([])
      for (let j=-1500;j<=1000;j++) max=Math.max(max,lower([...xs,...Array(h).fill(j)]))
      assert.ok(Math.abs(min-range.min)<1e-7)
      assert.ok(Math.abs(max-range.max)<0.05)
    }
  }
  for (const [i,r] of old.initial.entries()) {
    const range=probeReachability(p.gate.map(x=>x.values[i]),1)
    assert.ok(Math.abs(r.max-range.max)<1e-7 && Math.abs(r.min-range.min)<1e-7)
    assert.equal(r.movable,range.possible)
  }
  assert.equal(probeReachability(Array(8).fill(-1),1).possible,false)
  assert.equal(probeReachability(Array(8).fill(-1),4).possible,true)
  for (const bad of [0,1.5,65]) assert.throws(()=>probeReachability([0,0],bad))
  assert.throws(()=>probeReachability([1001,0],1))
})

test('committing to four returns reopens a channel that no first receipt could reopen',()=>{
  const p=prepareProbeHorizon(plan('optional'))
  const returns=new Map()
  for (let t=0;t<44;t++) {
    const {decision,mask,probe,spent}=p.next(scope,packet(t,returns.get(t)))
    if (t===0) assert.equal(decision.h,4)
    if (t===4||t===8||t===12) assert.equal(decision.h,0)
    if (probe) {
      assert.equal(probe.receiver,0)
      returns.set(probe.tick,reply(probe,1000))
    }
    if(t<3) assert.deepEqual(mask,p.initial)
    if(t>=15) assert.equal(mask[0],true)
    if(t>=16) assert.equal(spent,4)
  }
  assert.throws(()=>p.next(scope,packet(44)))
})

test('no remaining beneficiaries means no optional charge, including empty language ticks',()=>{
  const p=plan('optional')
  p.schedule.splice(3)
  p.schedule[1].size=0
  const r=prepareProbeHorizon(p)
  for(let t=0;t<3;t++) assert.equal(r.next(scope,packet(t)).spent,0)
})

test('crossed returns, missing permissions, overlap and overbudget cohorts fail closed',()=>{
  for (const patch of [{budget:10},{sources:[0,0,0,0,0]},{origins:[1,1,2,3,4].map(id)},
    {gate:plan().fit},{grade:1}]) assert.throws(()=>prepareProbeHorizon({...plan(),...patch}))
  for (const patch of [null,{source:4},{receiver:4},{doc:id(42)},{size:2},{scope:id(2)},
    {value:NaN},{grade:0}]) {
    const p=prepareProbeHorizon(plan())
    const r=reply(p.next(scope,packet(0)).probe,1)
    p.next(scope,packet(1));p.next(scope,packet(2))
    assert.throws(()=>p.next(scope,packet(3,patch?{...r,...patch}:null)))
    assert.throws(()=>p.next(scope,packet(3,r)))
  }
  const p=prepareProbeHorizon(plan())
  assert.throws(()=>p.next(null,packet(0)))
  assert.throws(()=>p.next(scope,packet(0)))
  const q=prepareProbeHorizon(plan())
  q.retire()
  assert.throws(()=>q.next(scope,packet(0)))
})
