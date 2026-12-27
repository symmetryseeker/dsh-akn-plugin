// Exploratory, after the original six-arm replay. Exact expectation over link
// states for each archived query. No random failure simulation or new inference.
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {tasks,labels,scenario,read} from './inputs.mjs'
import {classify} from './network.mjs'
import {compareRelayPaths} from '../../../packages/client/src/relay.ts'
import {hash} from '../science/design.mjs'

// In split order: local, A1, C1 via A, B1, C2 via B. A failed first hop also
// disconnects the corresponding second hop. A failed second hop leaves A/B.
export function visible(split,mask,direct){
  const [r,a,c1,b,c2]=split
  return [r,(mask&1)?a:null,(mask&2)?b:null,
    ((mask&4)&&(direct||(mask&1)))?c1:null,
    (direct?(mask&4):((mask&8)&&(mask&2)))?c2:null].filter(Boolean)
}
const expected=(correct,p,q)=>{
  const failure=correct.length===8?[p,p,q]:[p,p,p,p]
  const probs=correct.map((v,mask)=>failure.reduce((t,f,i)=>t*((mask>>i)&1?1-f:f),1))
  assert.ok(Math.abs(probs.reduce((a,v)=>a+v,0)-1)<1e-10)
  return correct.reduce((a,v,i)=>a+v*probs[i],0)
}
const round=x=>Number(x.toFixed(8))
const sizes=Array.from({length:40},(_,seed)=>scenario(seed,116))
const direct=Array(8).fill(0),split=Array(16).fill(0)
// Post-hoc stability diagnostic. Balance both sides of the feedback event.
const bins=[0,1].map(()=>({direct:Array(8).fill(0),split:Array(16).fill(0)}))
const calibration=new Set([0,1540].flatMap(start=>tasks.slice(start,start+1540)
  .map(x=>[hash('aen14/check/'+x.id),x.id]).sort().slice(0,770).map(x=>x[1])))
let exact=0
for(const [j,{paths,id}] of tasks.entries()){
  const bin=bins[calibration.has(id)?0:1]
  const views=Array.from({length:24},(_,k)=>visible(paths.split,k<8?k:k-8,k<8))
  for(const {book,withdrawn} of sizes){
    const predictions=views.map(view=>{
      const eligible=view.flatMap(x=>{
        const r=book.get(x.id)
        if(j>=1540&&withdrawn.has(r.revisionKey))return []
        return [{label:r.label,w:x.w}]
      })
      return classify(eligible).prediction
    })
    assert.equal(predictions[7],predictions[23])
    exact++
    for(let m=0;m<8;m++)if(predictions[m]===labels[id]){direct[m]++;bin.direct[m]++}
    for(let m=0;m<16;m++)if(predictions[8+m]===labels[id]){split[m]++;bin.split[m]++}
  }
}
const n=tasks.length*sizes.length
assert.equal(exact,n)
const original=JSON.parse(read('results.json')).scenarios[2]
assert.equal(direct[7]/40,original.stats.directWithdraw.correct)
const grid=[0,.05,.1,.2,.3].map(p=>{
  const up=expected(direct,p,0),down=expected(direct,p,1),via=expected(split,p,p)
  // Direct expectation = up + q*(down-up). Compare unrounded values.
  const qStar=up===down?null:(up-via)/(up-down)
  const qValues=[0,.05,.1,.2,.3,.5,1].map(q=>{
    const d=expected(direct,p,q)
    assert.ok(Math.abs(d-(up+q*(down-up)))<1e-7)
    return {q,directPct:round(100*d/n),deltaPP:round(100*(via-d)/n)}
  })
  return {p,viaPct:round(100*via/n),threshold:qStar===null?null:round(qStar),downWorse:down<up,qValues}
})
const diagnostic=grid.map(({p,qValues})=>{
  const [fit,check]=bins.map(b=>({
    directUp:expected(b.direct,p,0)*2/n,directDown:expected(b.direct,p,1)*2/n,via:expected(b.split,p,p)*2/n,
  }))
  const boundary=b=>round((b.directUp-b.via)/(b.directUp-b.directDown))
  return {p,fitThreshold:boundary(fit),checkThreshold:boundary(check),
    choices:qValues.map(({q})=>{
      const {recommendation}=compareRelayPaths({...fit,extraCost:0,lossLow:Math.max(0,q-.05),lossHigh:Math.min(1,q+.05)})
      const held=compareRelayPaths({...check,extraCost:0,lossLow:q,lossHigh:q})
      return {q,recommendation,checkDeltaPP:round(100*held.worst)}
    })}
})
const report={exploratory:true,noiseCount:116,queries:tasks.length,seeds:sizes.length,diagnostic,
  equalPredictionsAtFullConnectivity:exact,direct,split,grid}
if(process.argv.includes('--write'))writeFileSync(new URL('availability.json',import.meta.url),JSON.stringify(report,null,2)+'\n')
assert.deepEqual(report,JSON.parse(read('availability.json')))
for(const g of grid)console.log('edge loss',g.p,'direct threshold',g.threshold,'split %',g.viaPct,
  'delta pp at equal rates',g.qValues.find(x=>x.q===g.p).deltaPP,'at 50%',g.qValues.find(x=>x.q===.5).deltaPP)
