import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {names,pairs,sources,replay,load} from './policy.mjs'
import {hash} from '../science/design.mjs'
const out=k=>new URL(k,import.meta.url)
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length
const round=x=>Number(x.toFixed(6))
const results={offlineOnly:true,probesPerDataset:512,peerProbes:1536,arms:names,pairs,sources}
for(const ds of Object.keys(sources)){
  const panel=load(ds)
  const n=panel.reduce((s,x)=>s+x.test.length,0)
  assert.equal(n,ds==='bank'?3080:1797)
  assert.ok(panel.every(x=>x.probe.length===32))
  const changed=panel.map(p=>({...p,test:p.test.map(x=>({...x,gold:-999}))}))
  const delayed=structuredClone(panel)
  delayed[7].probe.forEach(r=>{r.gold=-999})
  const audit=replay(ds,panel,'rotate',0)
  const blind=replay(ds,changed,'rotate',0)
  assert.equal(audit.decisionHash,blind.decisionHash)
  assert.equal(audit.feedbackHash,blind.feedbackHash)
  assert.deepEqual(audit.epochsOut.slice(0,8),replay(ds,delayed,'rotate',0).epochsOut.slice(0,8))
  const data={n}
  for(const mode of ['clean','fixed','rotate']){
    const runs=Array.from({length:mode==='clean'?1:40},(_,seed)=>replay(ds,panel,mode,seed))
    const avg=f=>round(mean(runs.map(f)))
    const arms=Object.fromEntries(names.map((name,i)=>[name,{
      correct:avg(r=>r.totals.correct[i]),pct:avg(r=>100*r.totals.correct[i]/n),
      calls:avg(r=>r.totals.calls[i]),covered:avg(r=>r.totals.covered[i])
    }]))
    const comparisons=Object.fromEntries(pairs.map(([a,b],i)=>{
      const delta=r=>r.totals.gains[i]-r.totals.losses[i]
      const ds=runs.map(delta)
      const switched=avg(r=>[4,8,12].reduce((s,t)=>s+r.epochsOut[t].gains[i]-r.epochsOut[t].losses[i],0))
      return [a+'-'+b,{gain:avg(r=>r.totals.gains[i]),loss:avg(r=>r.totals.losses[i]),
        net:avg(delta),net15:avg(r=>delta(r)-.5*r.totals.losses[i]),net2:avg(r=>delta(r)-r.totals.losses[i]),
        deltaPP:avg(r=>100*delta(r)/n),range:[Math.min(...ds),Math.max(...ds)],positive:ds.filter(x=>x>0).length,
        negative:ds.filter(x=>x<0).length,switchNet:switched,otherNet:round(avg(delta)-switched)}]
    }))
    const timeline=panel.map(({test},t)=>({t,n:test.length,...Object.fromEntries(['correct','covered','calls','gains','losses'].map(f=>
      [f,runs[0].epochsOut[t][f].map((_,i)=>avg(r=>r.epochsOut[t][f][i]))]))}))
    const hashes=runs.map(({seed,decisionHash,feedbackHash,totals,epochsOut})=>({seed,decisionHash,feedbackHash,
      totals,epochHash:hash(epochsOut)}))
    data[mode]={arms,comparisons,timeline,hashes}
    console.log(ds,mode,pairs.slice(0,5).map(([a,b])=>{
      const s=comparisons[a+'-'+b]
      return s.deltaPP.toFixed(2)+'pp ('+s.positive+'/'+runs.length+')'
    }).join(' | '))
  }
  results[ds]=data
}
results.advance=['bank','digits'].every(k=>{
  const s=results[k].rotate.comparisons['recent-prefix']
  return s.net>0&&s.positive>=32
})
const raw=JSON.stringify(results,null,2)+'\n'
if(process.argv.includes('--write'))writeFileSync(out('results.json'),raw)
assert.equal(hash(readFileSync(out('results.json'),'utf8').replaceAll('\r\n','\n')),hash(raw))
console.log('Pass the prespecified routing gate:',results.advance)
