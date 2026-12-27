import {readFileSync,writeFileSync,existsSync,appendFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {hash,panelHash,models,arms,validate,entry,query,checkPacket,route,archive,select,answer,clean} from './design.mjs'

const [mode,dir='.work/study06',base]=process.argv.slice(2)
const live=mode==='live'
assert.ok(live||mode==='verify')
const tr=live?await import('../coevolution/transport.mjs'):null
const backend=live?tr.backend(base):null
const exchange=live?await import('./exchange.mjs'):null
const path=f=>join(dir,f)
const read=f=>readFileSync(path(f),'utf8')
const data=read('panel.json')
assert.equal(hash(data),panelHash)
const panel=JSON.parse(data)
panel.forEach(validate)
const source=Object.fromEntries(['prepare.py','design.mjs','exchange.mjs','run.mjs','../../../packages/client/src/relay.ts',
  '../coevolution/transport.mjs','../coevolution/policy.mjs','../coevolution/benchmark.mjs'].map(p=>
  [p,hash(readFileSync(new URL(p,import.meta.url),'utf8').replaceAll('\r\n','\n'))]))
const frozen=(file,x)=>{
  if(live&&!existsSync(path(file)))writeFileSync(path(file),JSON.stringify(x,null,2)+'\n',{flag:'wx'})
  assert.equal(hash(JSON.parse(read(file))),hash(x),'Mismatch '+file)
}
const config={source,panelHash,models,arms,
  primary:'mesh minus local on the same 216 unseen issues by 3 Qwen receivers, no Sol, accuracy in percentage points. Stratified paired bootstrap over issues retaining all receivers and per-repository sample size, 10000 draws seed 6106. Six independent repository clusters as sensitivity.',
  interaction:'mesh minus pool controls for access to identical historical issue IDs and true outcomes, with and without exchange while learning. Also direct predecessor only, random truthful network records, and four-node full network.',
  design:'Each node learns on two disjoint blocks of four historical tickets per repository with feedback. R0 without records, R1 with four. Send opaque packet references around directed ring, synchronous one-hop deliveries before R1, then full propagation. No shared model state. Test with four slots of three terms plus guess and resolution. Invalid=wrong. Single invocation per distinct (model,prompt). Retry transport errors only.',
  native:'Fourth ordinary node participates in four-node learning, Sol transfer excluded in local/direct/mesh/pool/random for Qwen. Native paired local vs four on first 4 temporal test cases in each repository.',
  limitations:'Modified component prediction with a historical component menu, not issue repair. Exact response reuse. Token caps and schema held constant, actual tokenizer lengths audited. No training on test outcomes.'}
if(live&&!existsSync(path('plan.json'))){
  assert.ok(!existsSync(path('calls.jsonl')))
  frozen('plan.json',{config,start:new Date().toISOString(),version:tr.version(),host:new URL(base).hostname})
}
const plan=JSON.parse(read('plan.json'))
assert.equal(hash(plan.config),hash(config))
if(live)assert.ok(tr.version()===plan.version&&new URL(base).hostname===plan.host)
const log=(...args)=>console.log(new Date().toISOString().slice(11,19),...args)
function ledger(name){
  const rows=existsSync(path(name))?read(name).trim().split('\n').filter(Boolean).map(JSON.parse):[]
  const map=new Map(rows.map(x=>[x.id,x]))
  assert.equal(map.size,rows.length)
  return map
}
const calls=ledger('calls.jsonl'),receipts=ledger('receipts.jsonl'),observed=new Set(),used=new Set()
assert.ok(![...calls.values()].some(x=>x.phase==='test')||existsSync(path('frozen.json')))
let halted=false
async function collect(q,phase){
  const {model,prompt,id,practice}=q
  const errors=[],start=Date.now()
  let v
  for(let n=0;n<3;n++){
    try{v=await(model===models[3]?tr.codex(dir,prompt):backend(model,prompt));break}
    catch(e){
      const msg=/^(CLI (incomplete|start)|HTTP \d{3})$/.test(e.message)?e.message:'transport'
      errors.push(msg)
      if(n===2||/^HTTP 4(?!29)/.test(msg)||halted){halted=true;throw Error(model+' '+msg)}
      await new Promise(ok=>setTimeout(ok,2000*(n+1)))
    }
  }
  assert.ok(!v.tools)
  const row={id,model,phase,text:clean(v.text,practice),ms:Date.now()-start,errors,input:v.input,output:v.output}
  appendFileSync(path('calls.jsonl'),JSON.stringify(row)+'\n')
  calls.set(id,row)
  if(calls.size%400===0)log(calls.size,'responses')
}
async function pool(items,fn){
  const queue=items.slice()
  const work=async()=>{while(queue.length&&!halted)await fn(queue.shift())}
  await Promise.all([work(),work()])
}
async function batch(phase,jobs){
  const all=[...new Map(jobs.map(x=>[x.id,x])).values()]
  const todo=all.filter(q=>!calls.has(q.id)).sort((a,b)=>a.id.localeCompare(b.id))
  log(phase,todo.length,'new',all.length,'unique',jobs.length,'scheduled')
  if(!live)assert.equal(todo.length,0)
  await Promise.all(models.map(m=>pool(todo.filter(x=>x.model===m),q=>collect(q,phase))))
  for(const q of all){
    const r=calls.get(q.id)
    assert.ok(r&&q.model===r.model&&(r.phase===phase||observed.has(q.id)))
    assert.equal(clean(r.text,q.practice),r.text)
    observed.add(q.id)
  }
}
const lineage=[],events=[],training=[],books={}
const short=c=>({digest:c.digest,index:c.index,path:c.path,task:c.task})
function learn(t,r,owner,branch,memory){
  const xs=t.rounds[r][owner]
  const trials=xs.map(x=>{
    const records=r?select(memory,x):[]
    const q=query(t,x,owner,records,true)
    const meta={repo:t.repo,round:r,branch,owner,task:x.id,inputs:records.map(short),request:q.id}
    return {q,x,meta}
  })
  return {t,r,owner,branch,trials}
}
async function train(jobs,phase){
  await batch(phase,jobs.flatMap(j=>j.trials.map(v=>v.q)))
  for(const j of jobs){
    const {t,owner,r,branch,trials}=j
    const tip=trials.map(({q,x})=>entry(x,calls.get(q.id).text)).join(' | ')
    assert.ok(checkPacket(tip))
    const id=hash([t.repo,owner,r,trials.map(v=>v.q.id),tip])
    j.packet={owner,id,tip,tasks:trials.map(v=>v.x.id)}
    for(const {q,x,meta} of trials){
      const pred=calls.get(q.id).text
      training.push({...meta,packet:id,ok:pred[0]===x.target,valid:!!pred})
    }
  }
  const todo=[...new Map(jobs.map(j=>[j.packet.id,j.packet])).values()].filter(p=>!receipts.has(p.id))
  log(phase,'MCP packets',todo.length,'new')
  if(!live)assert.equal(todo.length,0)
  await pool(todo,async p=>{
    const rec=await exchange.publish(dir,p.id,p.tip)
    appendFileSync(path('receipts.jsonl'),JSON.stringify(rec)+'\n')
    receipts.set(p.id,rec)
  })
  for(const {t,r,branch,packet:p} of jobs){
    const ref=receipts.get(p.id)
    assert.ok(ref&&ref.advice===p.tip&&ref.level==='H0'&&ref.revision===1&&ref.experienceId&&ref.recipeHash)
    used.add(p.id)
    p.digest=ref.digest
    p.tip=ref.advice
    lineage.push({repo:t.repo,r,branch,...p})
  }
}
function exchangeAt(t,size,hops,packets,phase){
  const {cards,events:sent}=route(packets,size,t.step,hops)
  for(const event of sent)events.push({repo:t.repo,phase,size,...event})
  return cards
}
const raw=panel.flatMap(t=>models.map((_,i)=>learn(t,0,i,'seed',[])))
await train(raw,'seed')
const next=[]
for(const t of panel){
  const first=raw.filter(j=>j.t===t).map(j=>j.packet)
  books[t.repo]={first}
  const local=route(first,4,t.step,0).cards
  for(let i=0;i<4;i++)next.push(learn(t,1,i,'local',local[i]))
  for(const size of [3,4]){
    const inbox=exchangeAt(t,size,1,first.slice(0,size),'before-feedback')
    for(let i=0;i<size;i++)next.push(learn(t,1,i,'ring'+size,inbox[i]))
  }
}
await train(next,'feedback')
const outcomes=[]
for(const t of panel){
  const {first}=books[t.repo]
  const second=branch=>next.filter(j=>j.t===t&&j.branch===branch).map(j=>j.packet)
  const independent=second('local')
  const local=route([...first,...independent],4,t.step,0).cards
  const central=archive([...first.slice(0,3),...independent.slice(0,3)])
  const mesh=exchangeAt(t,3,2,[...first.slice(0,3),...second('ring3')],'after-feedback')
  const four=exchangeAt(t,4,3,[...first,...second('ring4')],'after-feedback')
  for(let i=0;i<4;i++){
    const direct=i<3?mesh[i].filter(c=>c.path.length<=2):[]
    const views={local:local[i],direct,mesh:mesh[i],pool:central,random:mesh[i],four:four[i]}
    if(i<3){
      assert.deepEqual(mesh[i].map(c=>c.task).sort(),central.map(c=>c.task).sort())
      assert.equal(direct.length,16)
      assert.ok(mesh[i].every(c=>!c.path.includes(3)))
    }
    assert.equal(local[i].length,8)
    assert.equal(four[i].length,32)
    for(const x of t.test.slice(0,i===3?4:36))for(const arm of i===3?['local','four']:arms){
      const cards=select(views[arm],x,arm==='random')
      const q=query(t,x,i,cards,false)
      outcomes.push({q,t,x,node:i,arm,inputs:cards.map(short)})
    }
  }
}
const manifest={config:hash(config),lineage,training,events,assignments:outcomes.map(({q,t,x,node,arm,inputs})=>
  ({repo:t.repo,task:x.id,node,arm,request:q.id,inputs}))}
frozen('frozen.json',manifest)
log('locked',hash(manifest))
await batch('test',outcomes.map(o=>o.q))
const scores=outcomes.map(({q,t,x,node,arm,inputs})=>{
  const v=calls.get(q.id)
  const pred=answer(t,v.text)
  const hops=inputs.map(c=>arm==='pool'?0:c.path.length-1)
  return [t.repo,x.id,node,arm,q.id,pred,x.target,Number(pred===x.target),Number(!!pred),
    inputs.filter(c=>c.path[0]!==node).length,Math.max(...hops),v.input,v.output].join(',')
})
const csv='repo,task,node,arm,request,pred,target,ok,valid,foreign,maxhop,input,output\n'+scores.join('\n')+'\n'
if(live&&!existsSync(path('scores.csv')))writeFileSync(path('scores.csv'),csv)
assert.equal(hash(read('scores.csv').replaceAll('\r\n','\n')),hash(csv))
assert.equal(calls.size,observed.size)
assert.equal(receipts.size,used.size)
frozen('audit.json',{plan:hash(plan),frozen:hash(manifest),responses:hash([...calls.values()]),receipts:hash([...receipts.values()]),scores:hash(csv),count:calls.size,packets:used.size,rows:scores.length})
log('verified',scores.length,'paired records from',calls.size,'responses and',used.size,'packets')
