// Fixed diagnostics for study 92. No search over outcomes, thresholds or model subsets.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { assessBatchSeparation } from '../../../packages/evaluation/src/batch-separation.ts'

const file=f=>new URL(f,import.meta.url)
const raw=readFileSync(file('capacities.csv'),'utf8').replaceAll('\r\n','\n')
const [header,...data]=raw.trimEnd().split('\n')
assert.equal(header,'model,batch,requests,overlap,different,dHeld,qHeld')
assert.equal(data.length,400)
const design={batchSize:100,marginBps:20,criticalMicros:{lower:2794087,upper:2794088}}
const roster=Array.from({length:100},(_,i)=>String(i))
const report={design,digest:createHash('sha256').update(raw).digest('hex'),models:{}}
const names=['DenseNet','r_low_acc','PreResNet','ResNet']
for (const [j,name] of names.entries()) {
  const rows=data.slice(100*j,100*j+100).map((s,i)=>{
    assert.match(s,/^\d+(,\d+){6}$/)
    const [model,batch,requests,overlap,different,dHeld,qHeld]=s.split(',').map(Number)
    assert.equal(model,j)
    assert.equal(batch,i)
    const unique=requests-overlap
    assert.ok(requests<=5 && unique>=0 && different<=2*unique)
    assert.ok(dHeld+qHeld<=different && Math.max(dHeld,qHeld)<=unique)
    return {schedule:2*unique,answers:different-dHeld}
  })
  const group={}
  for(const phase of ['schedule','answers']){
    const capacities=rows.map((r,i)=>({id:roster[i],possibleGains:r[phase]}))
    const out=assessBatchSeparation({...design,roster,capacities})
    const t=out.peak ? Math.sqrt(Number(out.peak.numerator)/Number(out.peak.denominator)) : null
    group[phase]={...out,tUpper:t===null?null:Number(t.toFixed(7))}
    console.log(name,phase,out.gainCap,out.activeBatches,group[phase].tUpper,out.firstAboveUpper,out.status)
  }
  report.models[name]=group
}
const summary=JSON.stringify(report,null,2)+'\n'
if(process.argv.includes('--check')) {
  assert.equal(readFileSync(file('summary.json'),'utf8').replaceAll('\r\n','\n'),summary)
} else writeFileSync(file('summary.json'),summary)
