// Retrospective only. Reuse all three public graders, including their exposure checks.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { score as privateScore } from '../private/score.mjs'
import { analyze } from '../hard/score.mjs'
import { score as liveScore } from '../live/score.mjs'

const dir=name=>fileURLToPath(new URL('../'+name+'/results/',import.meta.url))
const total=(xs,f)=>xs.reduce((n,x)=>n+f(x),0)
const round=x=>Math.round(x*1e8)/1e8
function pair(n,base,after,wins,losses,fee,extraBytes) {
  assert.equal(after-base,wins-losses)
  assert.ok(wins<=n-base && losses<=base && fee>=0 && n>0)
  const changed=wins+losses
  const V=(1000*wins-1500*losses-10*changed)/n-fee
  return {n,base,after,wins,losses,extraBytes,fee,V:round(V),margin10:round(V-10),
    regressionLimit:losses?round((wins-.01*changed-n*fee/1000)/losses):null}
}
function local(panel,control) {
  const {n,wins,losses}=panel['Pvs'+control],{P}=panel.arms,b=panel.arms[control]
  return pair(n,b.pass,P.pass,wins.length,losses.length,0,P.bytes-b.bytes)
}
const priv=privateScore()
const primary=local(priv.focus,'M')
const templates=Object.fromEntries(Object.entries(priv.byTemplate).filter(([,r])=>r.PvsM)
  .map(([name,task])=>[name,local(task,'M')]))
const blocks=Object.values(templates)
assert.equal(blocks.length,2)
assert.ok(blocks.every(b=>b.n===16))
assert.equal(primary.V,total(blocks,b=>b.V)/2)
const resamples=blocks.flatMap(a=>blocks.map(b=>(a.V+b.V)/2)).sort((a,b)=>a-b)
const missing=priv.other.arms.P
assert.equal(priv.all.PvsG.n,missing.n+primary.n)
const privatePanel={
  primary,templates,deleteOneRange:[resamples[0],resamples[3]],bootstrapMeans:resamples,
  exactPercentile95:[resamples[0],resamples[3]],allAgainstGeneric:local(priv.all,'G'),
  focusAgainstGeneric:local(priv.focus,'G'),unobservedMethodCalls:missing.n,
  // Endpoint completions for the missing same-format generic arm, not real observations.
  allWithHypotheticalM:[missing.n,0].map(count=>pair(priv.all.PvsG.n,primary.base+count,
    primary.after+missing.pass,primary.wins+(count?0:missing.pass),
    primary.losses+(count?missing.n-missing.pass:0),0,null))
}
const recovery={}
for(const phases of [['pilot'],['holdout'],['pilot','holdout']]) {
  const {summary:s}=analyze(dir('hard'),phases)
  const out=recovery[phases.length===1?phases[0]:'all']={n:s.n,failed:s.failed.length}
  for(const [a,b] of [['R','B'],['B','C']]) {
    const key=b+'-'+a,av=s.arms[a],bv=s.arms[b]
    const {corrected,regressed}=s.paired[key].afterFailure
    assert.equal(av.policy.calls,s.n+s.failed.length)
    assert.equal(av.policy.calls,bv.policy.calls)
    out[key]=pair(s.n,av.cumulative,bv.cumulative,corrected.length,regressed.length,
      Number(b==='C'),bv.policy.contextBytes-av.policy.contextBytes)
  }
}
const live=['discovery','holdout'].map(k=>liveScore(dir('live'),k))
const first={}
for(const [a,b] of [['A','B'],['B','C']]) {
  const key=b+'-'+a
  const counts=live.map(s=>s.comparisons[key])
  const summarize=(arm,measure)=>total(live,r=>r.arms[arm][measure])
  first[key]={...pair(total(counts,r=>r.n),summarize(a,'pass'),summarize(b,'pass'),
    total(counts,r=>r.corrected.length),total(counts,r=>r.regressed.length),Number(b==='C'),
    total(live,r=>r.arms[b].contextBytes.total-r.arms[a].contextBytes.total)),
    samePromptFlips:total(counts,r=>r.flipsOnSamePrompt.length),
    differentPromptNet:total(counts,r=>r.differentPromptNet)}
}
// Binomial upper tails by convolution. Do not interpret this as a power calculation for live calls.
function binomial(n,p) {
  let probs=[1]
  for(let i=0;i<n;i++) probs=Array.from({length:i+2},(_,k)=>(probs[k]??0)*(1-p)+(probs[k-1]??0)*p)
  return probs
}
const planning=[]
for(let n=1;n<=100;n++) {
  const nulls=binomial(n,.5),alt=binomial(n,.8)
  const critical=nulls.findIndex((_,k)=>total(nulls.slice(k),x=>x)<=.05)
  const power=critical===-1?0:total(alt.slice(critical),x=>x)
  planning.push({n,critical:critical<0?null:critical,power:round(power)})
  if(power>=.8) break
}
const payload={privatePanel,recovery,first,planning}
writeFileSync(new URL('summary.json',import.meta.url),JSON.stringify(payload,null,2)+'\n')
console.log({primary,recovery:recovery.all,first,minDesign:planning.at(-1)})
