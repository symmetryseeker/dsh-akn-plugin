import {readFileSync,writeFileSync,appendFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {receivers,authors,sol,neutral,hash,read,load,request,solve,mark,teach,admissible} from './protocol.mjs'
import {chooseValidatedRoute} from '../../../packages/client/src/route.ts'

const [mode,dir='.work/study05',base]=process.argv.slice(2)
const live=mode==='live'
assert.ok(live||mode==='verify')
const tr=live?await import('../coevolution/transport.mjs'):null
const send=live?tr.backend(base):null
const path=x=>join(dir,x)
const {questions,splits,answers,pins}=load(dir)
const log=(...a)=>console.log(new Date().toISOString().slice(11,19),...a)
const source=Object.fromEntries(['run.mjs','protocol.mjs','prepare.py','exchange.mjs','../coevolution/transport.mjs',
  '../coevolution/policy.mjs','../coevolution/benchmark.mjs','../../../packages/client/src/route.ts'].map(p=>
  [p,hash(readFileSync(new URL(p,import.meta.url),'utf8').replaceAll('\r\n','\n'))]))
const frozen=(name,x)=>{
  if(!existsSync(path(name))&&live)writeFileSync(path(name),JSON.stringify(x,null,2)+'\n',{flag:'wx'})
  assert.deepEqual(read(path(name)),x)
}
const config={source,pins,receivers,authors,neutral,splits,
  primary:'Difference in triage accuracy (file hit or correct Z) of receiver-specific confirmed route minus neutral, all 300 test issues. Macro average three receivers per item. Repository-cluster bootstrap, seed 5105, 10000 draws.',
  secondary:'Compare unconfirmed, own, each fixed mentor. Report hit when available, correct retrieval request when absent, invalid count. Equal-repo sensitivity. Success requires no parsing repairs.',
  policy:'Select by accuracy gain then available hit gain then invalid reduction then mentor ID. Require >0 total gain and no extra invalid responses. Roll back to neutral on confirmation loss in accuracy, available hits or validity. No next-best fallback.',
  fallback:'One public tip per mentor based solely on its five practice outcomes. Ineligible output maps to neutral. Exact duplicate prompts on same model reuse outcome. One response per task. No retry on bad format.',
  conditions:'Qwen temperature 0.35, single-turn, max 96 tokens. Native Codex low effort. Model/tool errors abort, transport failures retried up to twice.'}
if(live&&!existsSync(path('plan.json'))){
  assert.ok(!existsSync(path('calls.jsonl')))
  frozen('plan.json',{config,created:new Date().toISOString(),cli:tr.version(),host:new URL(base).hostname})
}
const plan=read(path('plan.json'))
assert.deepEqual(plan.config,config)
if(live)assert.ok(tr.version()===plan.cli&&new URL(base).hostname===plan.host)
const saved=existsSync(path('calls.jsonl'))?readFileSync(path('calls.jsonl'),'utf8').split('\n').filter(Boolean).map(JSON.parse):[]
const calls=new Map(saved.map(x=>[x.id,x]))
assert.equal(calls.size,saved.length)
assert.ok(!saved.some(x=>x.phase==='test')||existsSync(path('routes.json')))
const seen=new Set()
let stop=false
async function collect(q,phase){
  const {model,id,prompt,kind}=q,errors=[],start=Date.now()
  for(let n=0;n<3;n++){
    let r
    try{r=await(model===sol?tr.codex(dir,prompt):send(model,prompt))}
    catch(e){
      const msg=/^(HTTP \d{3}|CLI (incomplete|start))$/.test(e.message)?e.message:'transport'
      errors.push(msg)
      if(n===2||/^HTTP 4(?!29)/.test(msg)||stop){stop=true;throw Error(model+' '+msg)}
      await new Promise(ok=>setTimeout(ok,(n+1)*2000))
      continue
    }
    assert.ok(!r.tools)
    const safe=kind==='write'?admissible(r.text):/^[A-Z]$/.test(r.text)
    const row={id,model,kind,phase,text:safe?r.text:'',ms:Date.now()-start,errors,input:r.input,output:r.output}
    appendFileSync(path('calls.jsonl'),JSON.stringify(row)+'\n')
    calls.set(id,row)
    if(calls.size%300===0)log(calls.size,'unique requests')
    return
  }
}
async function batch(phase,jobs){
  const unique=[...new Map(jobs.map(x=>[x.id,x])).values()]
  const todo=unique.filter(x=>!calls.has(x.id)).sort((a,b)=>a.id.localeCompare(b.id))
  log(phase,todo.length,'new /',unique.length,'unique')
  if(!live)assert.equal(todo.length,0)
  await Promise.all(authors.map(async m=>{
    const pending=todo.filter(x=>x.model===m)
    const worker=async()=>{while(pending.length&&!stop)await collect(pending.shift(),phase)}
    await Promise.all([worker(),worker()])
  }))
  for(const q of unique){
    const x=calls.get(q.id)
    assert.ok(x&&x.model===q.model&&x.kind===q.kind&&(seen.has(q.id)||x.phase===phase))
    assert.ok(!x.text||(q.kind==='write'?admissible(x.text):/^[A-Z]$/.test(x.text)))
    seen.add(q.id)
  }
}
const prompt=(model,k,tip)=>request(model,solve(questions[k],tip))
function trial(model,k,tip){
  const {id}=prompt(model,k,tip)
  assert.ok(seen.has(id))
  const v=calls.get(id).text
  return {taskId:k,id,...mark(questions[k],answers[k],v)}
}
await batch('practice',authors.flatMap(m=>splits.practice.map(k=>prompt(m,k,neutral))))
const drafts=authors.map(m=>request(m,teach(splits.practice.map(k=>trial(m,k,neutral))),'write'))
await batch('write',drafts)
const tips={neutral}
for(const q of drafts){
  const tip=calls.get(q.id).text
  if(!tip){tips[q.model]=neutral;continue}
  const file='receipt-'+q.id+'.json'
  if(!existsSync(path(file))&&live){
    const {publish}=await import('./exchange.mjs')
    frozen(file,await publish(dir,q.id,tip))
  }
  const ref=read(path(file))
  assert.ok(ref.advice===tip&&ref.id===q.id&&ref.level==='H0'&&ref.revision===1&&ref.experienceId&&ref.digest&&ref.recipeHash)
  tips[q.model]=ref.advice
}
frozen('tips.json',tips)
log('accepted tips',authors.filter(m=>tips[m]!==neutral).length)
const grid=phase=>receivers.flatMap(model=>Object.values(tips).flatMap(tip=>splits[phase].map(k=>prompt(model,k,tip))))
for(const phase of ['select','confirm'])await batch(phase,grid(phase))
const routes={}
for(const m of receivers){
  const candidates=Object.entries(tips).map(([id,tip])=>({id,
    selection:splits.select.map(k=>trial(m,k,tip)),confirmation:splits.confirm.map(k=>trial(m,k,tip))}))
  const [base,...others]=candidates
  const route=chooseValidatedRoute(base,others)
  routes[m]={route,candidates}
  log(m,route.proposed,route.reason)
}
frozen('routes.json',{config:hash(config),tips:hash(tips),routes})
log('frozen',hash(routes))
await batch('test',grid('test'))
const results=[]
for(const m of receivers)for(const k of splits.test){
  const {route}=routes[m]
  for(const [arm,author] of Object.entries({baseline:'neutral',own:m,proposed:route.proposed,confirmed:route.selected,
      ...Object.fromEntries(authors.map(a=>[a,a]))})){
    const t=trial(m,k,tips[author])
    results.push([questions[k].repo,k,m,arm,author,t.id,+t.ok,+t.valid,+t.available,+t.abstain].join(','))
  }
}
const csv='repo,task,receiver,arm,source,request,ok,valid,available,abstain\n'+results.join('\n')+'\n'
if(live&&!existsSync(path('scores.csv')))writeFileSync(path('scores.csv'),csv)
assert.equal(hash(readFileSync(path('scores.csv'),'utf8').replaceAll('\r\n','\n')),hash(csv))
assert.equal(calls.size,seen.size)
frozen('audit.json',{plan:hash(plan),calls:hash([...calls.values()]),count:calls.size,scores:hash(csv),rows:results.length,routes:hash(routes)})
log('verified',results.length,'scores /',calls.size,'model responses')
