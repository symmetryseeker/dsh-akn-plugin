// Default replay needs only the committed evidence and Node 24.
// --rebuild repeats retrieval using the pinned public corpus. --pack needs private ledgers.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {hash,hosts,arms,json,outputs,previous,data,lines,supportJobs,parseCodes} from './design.mjs'
import {build,loadTest,requests,retrieve} from './route.mjs'
import {unpack} from './packets.mjs'
import {checkRevision} from '../../../packages/client/src/governance.ts'

const out=k=>new URL('./evidence/'+k,import.meta.url)
const read=k=>readFileSync(out(k),'utf8').replaceAll('\r\n','\n')
const load=k=>JSON.parse(read(k+'.json'))
const pack=process.argv.includes('--pack')
const full=pack||process.argv.includes('--full')
const rebuild=full||process.argv.includes('--rebuild')
const plan=load('plan')
assert.equal(hash(plan),'8a77b7633c3827b344c9d3fb76325120e8de36cd21e27341517b583e95a6c997')
assert.deepEqual(parseCodes('0 | 76, 1;02',4),[0,76,1,2])
for(const t of ['77','1.','0 1','-1',''])assert.deepEqual(parseCodes(t,1),[-1])
function verify(name,v){
  if(pack)writeFileSync(out(name+'.json'),JSON.stringify(v,null,2)+'\n')
  else assert.deepEqual(load(name),v)
}
function csv(name,rows){
  const keys=Object.keys(rows[0])
  const body=[keys.join(','),...rows.map(r=>keys.map(k=>r[k]).join(','))].join('\n')+'\n'
  if(pack)writeFileSync(out(name),body)
  else assert.ok(read(name)===body,'Changed '+name)
}
if(full){
  loadTest()
  assert.deepEqual(json('plan.json'),plan)
  verify('receipts',json('seal.json'))
  verify('source',outputs('history'))
  verify('attempts',outputs('test'))
  verify('errors',outputs('errors'))
  verify('support',previous().map(({id,node,gold,guess})=>({id,node,gold,guess})))
}
const receipts=load('receipts')
const source=load('source')
const attempts=load('attempts')
const prior=load('support')
assert.equal(hash(receipts),plan.prior)
assert.deepEqual(unpack(prior,receipts).map(({text,...fields})=>fields),prior)
if(full){
  // In addition to byte equality against the pre-inference seal, check a single
  // H0 read-back against the saved local MCP log. No independent attestation.
  const log=new Map(lines('receipts.jsonl').map(r=>[r.id,r]))
  for(const s of receipts){
    const r=log.get(s.id)
    const proposal={scope:'intent-review',subject:s.id,revision:1,digest:s.digest,content:s.advice}
    const view={...proposal,subject:r.id,content:r.advice,digest:r.digest,revision:r.revision,
      witness:'isolated-readback',upstream:r.id,validUntil:2,withdrawn:false}
    assert.equal(checkRevision(proposal,[view],1,1),'matched')
  }
}
const valid=n=>Number.isInteger(n)&&n>=0&&n<77
const book=new Map(prior.map(r=>[r.id,r]))
assert.equal(book.size,770)
assert.ok(prior.every(r=>valid(r.gold)))
function checkResponse(r,node,n,note){
  assert.equal(r.route,['completions','messages','responses','native'][node])
  assert.equal(r.received,note)
  assert.equal(r.answer.length,n)
  assert.ok(r.answer.every(valid)||r.answer.every(v=>v===-1))
}
assert.equal(source.length,112)
for(const [i] of hosts.entries()){
  const mine=prior.filter(r=>r.node===i)
  for(let j=0;j<mine.length;j+=7){
    const r=source.find(x=>x.id==='history/'+i+'/'+j/7)
    const guesses=mine.slice(j,j+7).map(x=>x.guess)
    checkResponse(r,i,guesses.length,false)
    assert.deepEqual(r.answer,guesses)
  }
}
if(rebuild){
  const {items,live}=data(true)
  const {labels}=data()
  const past=supportJobs().flatMap(j=>{
    const r=source.find(x=>x.id===j.id)
    assert.equal(requests([j])[0][1],r.key)
    return j.group.map((x,k)=>({...x,guess:r.answer[k]}))
  })
  assert.deepEqual(past.map(({text,...r})=>r),prior)
  const history=unpack(past,receipts)
  const built=build(history,live,labels)
  assert.deepEqual(built,build(history,live.map(({gold,...r})=>r),labels))
  assert.deepEqual(requests(built.jobs),plan.requests)
  verify('routes',built.routes)
  verify('targets',live.map(({id,node,gold})=>({id,node,gold})))
  const all=retrieve(history,items.map(({id,text})=>({id,node:id%4,text})))
  csv('retrieval.csv',all.map(({id,node,local,network})=>({id,node,gold:items[id].gold,local,network})))
  console.log('Rebuilt all prompts blind to target labels. Sharded and pooled retrieval agree.')
}
const routes=load('routes')
const targets=load('targets')
assert.equal(hash(routes),plan.routes)
assert.equal(routes.length,308)
assert.equal(targets.length,308)
assert.equal(new Set(targets.map(x=>x.id)).size,308)
const ledger=new Map(plan.requests)
const calls=new Map(attempts.map(x=>[x.key,x]))
assert.equal(ledger.size,176)
assert.equal(calls.size,attempts.length)
assert.equal(calls.size,new Set(ledger.values()).size)
for(const r of attempts){
  const [,i,,arm]=r.id.split('/')
  assert.equal(r.key,ledger.get(r.id))
  checkResponse(r,+i,7,arm!=='none')
}
const fullRows=read('retrieval.csv').trim().split('\n').slice(1)
assert.equal(fullRows.length,3080)
const numeric=x=>x===''?null:Number(x)
const all=fullRows.map((line,i)=>{
  const [id,node,gold,local,network]=line.split(',').map(numeric)
  assert.equal(id,i)
  assert.equal(node,i%4)
  assert.ok(valid(gold)&&(local===null||book.get(local)?.node===node)&&(network===null||book.has(network)))
  assert.ok(local===null||network!==null)
  return {id,node,gold,local,network}
})
for(let k=0;k<77;k++){
  assert.equal(all.filter(r=>r.gold===k).length,40)
  assert.equal(prior.filter(r=>r.gold===k).length,10)
}
const rows=[]
for(const [node] of hosts.entries()){
  const subset=targets.filter(r=>r.node===node)
  assert.equal(new Set(subset.map(t=>t.gold)).size,77)
  for(const [k,{id,gold}] of subset.entries()){
    const b=Math.floor(k/7)
    const {local,network}=routes.find(r=>r.id===id&&r.node===node)
    assert.equal(all[id].gold,gold)
    assert.equal(all[id].network,network)
    assert.ok(local===null||book.get(local)?.node===node)
    if(node===id%4)assert.equal(all[id].local,local)
    const source=book.get(network)
    const r={id,node,b,gold,localID:local,networkID:network,author:source?.node??'',
      priorResult:!source?'missing':source.guess<0?'invalid':source.gold===source.guess?'correct':'wrong'}
    for(const a of arms)r[a]=calls.get(ledger.get(['test',node,b,a].join('/'))).answer[k%7]
    rows.push(r)
  }
}
csv('scores.csv',rows)
console.log('Verified',prior.length,'past decisions,',rows.length,'live targets,',attempts.length,'test responses,',all.length,'lookup rows')
