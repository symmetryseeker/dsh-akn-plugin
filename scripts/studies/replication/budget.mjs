// Blinded stage-one usage audit. Does not read any label, calculate accuracy,
// contact a model, change a seal or authorize another pool.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {models,hosts,historyJobs,completed,lines,plan,schedule,hash} from './jobs.mjs'
const published=new URL('first-pool.json',import.meta.url)
const live=process.argv.includes('--live')
const write=process.argv.includes('--write')
if(write)assert.ok(live)
function bounds(rows){
  let min=0,max=0
  for(const {cards} of rows){
    const checked=new Set([cards.local,cards.network,cards.random,cards.directory])
    const raw=new Set([cards.localRaw,cards.raw])
    checked.delete(null);raw.delete(null)
    min+=1+checked.size
    max+=1+checked.size+raw.size
  }
  return {min,max}
}
function compute(){
  const targets=schedule()
  const nodes=hosts.map((host,i)=>{
    const tasks=historyJobs(i,1)
    const map=completed('history',i,tasks,0)
    const rows=tasks.map(j=>map.get(j.id))
    const failed=lines('history-errors-'+i+'.jsonl').filter(x=>x.id.startsWith('history/0/'))
    assert.equal(rows.length,112)
    assert.ok(rows.every(r=>['input','output','ms'].every(k=>Number.isSafeInteger(r[k])&&r[k]>=0)))
    const sum=k=>rows.reduce((v,r)=>v+r[k],0)
    return {host,model:models[i],requests:rows.length,retries:failed.length,input:sum('input'),output:sum('output'),
      elapsedSumMs:sum('ms'),orderedLedger:hash(rows),testCalls:bounds(targets.filter(t=>t.node===i))}
  })
  return {phase:'history',pool:0,blind:true,schedule:plan.schedule,nodes}
}
if(write)writeFileSync(published,JSON.stringify(compute(),null,2)+'\n',{flag:'wx'})
const report=JSON.parse(readFileSync(published,'utf8'))
if(live)assert.deepEqual(report,compute())
assert.equal(report.schedule,plan.schedule)
assert.equal(report.nodes.length,4)
assert.ok(report.pool===0&&report.blind===true&&report.phase==='history')
const archive=JSON.parse(readFileSync(new URL('archive-0.json',import.meta.url),'utf8'))
assert.equal(archive.schedule,plan.schedule)
assert.ok(archive.pool===0&&archive.records===448&&archive.receipts===16)
assert.match(archive.seal,/^[a-f0-9]{64}$/)
assert.deepEqual(archive.ledgers,report.nodes.map(r=>r.orderedLedger))
const total={requests:0,retries:0,input:0,output:0,min:0,max:0,proxyMin:0,proxyMax:0}
for(const [i,r] of report.nodes.entries()){
  assert.equal(r.host,hosts[i])
  assert.equal(r.model,models[i])
  assert.equal(r.requests,112)
  assert.match(r.orderedLedger,/^[a-f0-9]{64}$/)
  const {min,max}=r.testCalls
  assert.ok(min>=1274&&max>=min&&max<=1274*7)
  for(const k of ['requests','retries','input','output'])total[k]+=r[k]
  total.min+=min;total.max+=max
  total.proxyMin+=min*r.input/r.requests
  total.proxyMax+=max*r.input/r.requests
  console.log(r.host,r.requests,r.input,r.output,r.elapsedSumMs,min,max)
}
console.log('First history pool',total.requests,total.retries,total.input,total.output)
console.log('Remaining history forecast',total.input*27,'all history',total.input*28)
console.log('Test call bounds',total.min,total.max,'at pilot mean input',Math.round(total.proxyMin),Math.round(total.proxyMax))
console.log('Combined at history mean, excludes added note tokens',Math.round(total.proxyMin+total.input*28),Math.round(total.proxyMax+total.input*28))
