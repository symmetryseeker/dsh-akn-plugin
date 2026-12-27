import {readFileSync,writeFileSync,existsSync,appendFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {hash,models,arms,panelHash,validate,practice,parse,makePacket,inbox,solve} from './design.mjs'

const [mode,root='.work/study07',base]=process.argv.slice(2)
const live=mode==='live'
assert.ok(live||mode==='verify')
const tr=live?await import('../coevolution/transport.mjs'):null
const backend=live?tr.backend(base):null
const exchange=live?await import('./exchange.mjs'):null
const path=k=>join(root,k)
const read=k=>readFileSync(path(k),'utf8')
assert.equal(hash(read('panel.json')),panelHash)
const data=JSON.parse(read('panel.json'))
data.forEach(validate)
assert.equal(new Set(data.flatMap(t=>[...t.history.flat(),...t.batches.flat()].map(x=>x.id))).size,240)
const source=Object.fromEntries(['run.mjs','design.mjs','exchange.mjs','prepare.py','../flow/prepare.py',
  '../coevolution/transport.mjs','../coevolution/benchmark.mjs','../coevolution/policy.mjs','../../../packages/client/src/relay.ts',
  '../../../packages/client/src/consensus.ts','../../../docs/study-07-plan.md'].map(p=>
  [p,hash(readFileSync(new URL(p,import.meta.url),'utf8').replaceAll('\r\n','\n'))]))
const freeze=(k,obj)=>{
  if(live&&!existsSync(path(k)))writeFileSync(path(k),JSON.stringify(obj,null,2)+'\n',{flag:'wx'})
  assert.equal(hash(JSON.parse(read(k))),hash(obj),'Changed '+k)
}
const plan={source,panelHash,models,arms,preregistration:'725fa64e9fba643590f3c00ec127e649e901fc66',
  primary:'joint verified minus local, paired whole repository sign flips, two-sided 0.05, cluster bootstrap 10000 seed 7107',
  protocol:'One paired panel per receiver and arm. Unknown cue defaults to first for an invalid practice batch. Invalid test batch scores zero. Same model and prompt share one response. Transport retry only.'}
freeze('plan.json',plan)
const log=(...a)=>console.log(new Date().toISOString().slice(11,19),...a)
function ledger(k){
  const rows=existsSync(path(k))?read(k).trim().split('\n').filter(Boolean).map(JSON.parse):[]
  const map=new Map(rows.map(x=>[x.id,x]))
  assert.equal(rows.length,map.size)
  return map
}
const calls=ledger('calls.jsonl'),receipts=ledger('receipts.jsonl'),seen=new Set()
assert.ok(![...calls.values()].some(r=>r.phase==='test')||existsSync(path('network.json')))
let halted=false
async function collect(job,phase){
  const {id,model,prompt}=job.q
  const start=Date.now()
  let v
  const errors=[]
  for(let n=0;n<3;n++){
    try{v=await(model===models[3]?tr.codex(root,prompt):backend(model,prompt));break}
    catch(e){
      const msg=/^(CLI (incomplete|start)|HTTP \d{3})$/.test(e.message)?e.message:'transport'
      errors.push(msg)
      if(halted||n===2||/^HTTP 4(?!29)/.test(msg)){halted=true;throw Error(model+' '+msg)}
      await new Promise(ok=>setTimeout(ok,(n+1)*2500))
    }
  }
  assert.ok(!v.tools)
  const row={id,model,phase,results:parse(v.text,job.n,phase==='practice'),errors,
    input:v.input,output:v.output,ms:Date.now()-start}
  appendFileSync(path('calls.jsonl'),JSON.stringify(row)+'\n')
  calls.set(id,row)
  if(calls.size%50===0)log('responses',calls.size)
}
async function workers(jobs,task){
  const queue=jobs.slice()
  const worker=async()=>{while(queue.length&&!halted)await task(queue.shift())}
  await Promise.all([worker(),worker()])
}
async function batch(phase,jobs){
  const unique=[...new Map(jobs.map(x=>[x.q.id,x])).values()]
  const todo=unique.filter(x=>!calls.has(x.q.id)).sort((a,b)=>a.q.id.localeCompare(b.q.id))
  log(phase,todo.length,'new /',jobs.length,'scheduled')
  if(!live)assert.equal(todo.length,0)
  await Promise.all(models.map(m=>workers(todo.filter(x=>x.q.model===m),j=>collect(j,phase))))
  for(const {q,n} of unique){
    const r=calls.get(q.id)
    assert.ok(r&&r.model===q.model&&r.phase===phase)
    assert.deepEqual(r.results,parse(r.results.join(' '),n,phase==='practice'))
    seen.add(q.id)
  }
}
const seeds=data.flatMap(t=>models.map((_,node)=>({t,node,n:2,q:practice(t,node)})))
await batch('practice',seeds)
const candidates=seeds.map(({t,node,q})=>({...makePacket(t,node,calls.get(q.id).results),scope:t.scope,request:q.id}))
const todo=candidates.filter(x=>!receipts.has(x.id))
if(!live)assert.equal(todo.length,0)
log('new isolated AEN packets',todo.length)
await workers(todo,async p=>{
  const r=await exchange.publish(root,p.id,p.tip)
  appendFileSync(path('receipts.jsonl'),JSON.stringify(r)+'\n')
  receipts.set(p.id,r)
})
assert.equal(receipts.size,candidates.length)
const packets=candidates.map(p=>{
  const r=receipts.get(p.id)
  assert.ok(r&&r.advice===p.tip&&r.level==='H0'&&r.revision===1&&r.recipeHash&&r.experienceId)
  return {...p,tip:r.advice,digest:r.digest}
})
const networks=data.map(t=>inbox(t,packets.filter(p=>p.scope===t.scope)))
const jobs=data.flatMap((t,i)=>networks[i].nodes.flatMap(({node,tables})=>arms.flatMap(arm=>
  t.batches.map((items,b)=>({t,node,arm,b,items,n:items.length,q:solve(t,node,tables[arm],items)})))))
const lock={packets,networks,inputs:jobs.map(j=>[j.t.scope,j.node,j.arm,j.b,j.q.id])}
freeze('network.json',lock)
log('frozen network',hash(lock))
await batch('test',jobs)
const rows=[]
for(const {t,node,arm,b,items,q} of jobs){
  const r=calls.get(q.id)
  for(const [i,x] of items.entries()){
    const value=r.results[i]
    const c='ABCD'[x.component],z=t.queues[x.component]
    rows.push([t.repo,t.scope,x.id,node,arm,b,q.id,value,c+z,+!!value,+(value[0]===c),+(value[1]===z),+(value===c+z),
      +(x.component===t.stale)].join(','))
  }
}
assert.equal(rows.length,2688)
assert.equal(seen.size,calls.size)
const csv='repo,scope,item,node,arm,batch,request,pred,target,valid,component,queue,joint,fault\n'+rows.join('\n')+'\n'
if(live&&!existsSync(path('scores.csv')))writeFileSync(path('scores.csv'),csv)
assert.equal(hash(read('scores.csv').replaceAll('\r\n','\n')),hash(csv))
freeze('audit.json',{plan:hash(plan),network:hash(lock),receipts:hash([...receipts.values()]),calls:hash([...calls.values()]),
  scores:hash(csv),count:calls.size,rows:rows.length})
log('verified',rows.length,'scores from',calls.size,'calls')
