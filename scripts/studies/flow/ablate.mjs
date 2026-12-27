// Post hoc mechanisms only, specified after inspecting the main comparison.
// Keep the same frozen selection. Hide guesses with the existing unknown marker.
import {existsSync,readFileSync,appendFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {query,models,clean,answer,hash,panelHash} from './design.mjs'
const [mode,root='.work/study06',base]=process.argv.slice(2)
const live=mode==='live'
assert.ok(live||mode==='verify')
const path=k=>join(root,k)
const read=k=>JSON.parse(readFileSync(path(k),'utf8'))
const frozen=read('frozen.json')
const audit=read('audit.json')
assert.equal(hash(frozen),audit.frozen)
assert.equal(hash(readFileSync(path('panel.json'),'utf8')),panelHash)
const data=read('panel.json')
const packets=new Map(frozen.lineage.map(c=>[c.digest,c]))
const config={parent:audit.frozen,source:hash(readFileSync(new URL('./ablate.mjs',import.meta.url),'utf8').replaceAll('\r\n','\n')),
  purpose:'Explicitly exploratory after primary outcomes. Same historical records per arm; replace prior guess with unknown for both local and mesh. No-record group uses shorter prompts. Qwen only, one draw.'}
if(live&&!existsSync(path('ablate-plan.json')))writeFileSync(path('ablate-plan.json'),JSON.stringify(config,null,2)+'\n',{flag:'wx'})
assert.deepEqual(read('ablate-plan.json'),config)
const tr=live?await import('../coevolution/transport.mjs'):null
const backend=live?tr.backend(base):null
if(live)assert.equal(new URL(base).hostname,read('plan.json').host)
const jobs=[]
for(const a of frozen.assignments){
  if(a.node===3||!['mesh','local'].includes(a.arm))continue
  const t=data.find(t=>t.repo===a.repo),x=t.test.find(x=>x.id===a.task)
  const v=a.inputs.map(c=>({text:packets.get(c.digest).tip.split(' | ')[c.index]}))
  assert.equal(query(t,x,a.node,v,false).id,a.request)
  const hidden=v.map(c=>({text:c.text.replace(/ [A-HZ?] to /,' ? to ')}))
  jobs.push({t,x,node:a.node,arm:a.arm+'-verified',q:query(t,x,a.node,hidden,false)})
  if(a.arm==='local')jobs.push({t,x,node:a.node,arm:'none',q:query(t,x,a.node,[],false)})
}
assert.equal(jobs.length,1944)
const file=path('ablate.jsonl')
const rows=existsSync(file)?readFileSync(file,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[]
const calls=new Map(rows.map(x=>[x.id,x]))
assert.equal(calls.size,rows.length)
const prompts=[...new Map(jobs.map(x=>[x.q.id,x.q])).values()]
const remaining=prompts.filter(q=>!calls.has(q.id)).sort((a,b)=>a.id.localeCompare(b.id))
console.log(remaining.length,'new /',prompts.length,'unique')
if(!live)assert.equal(remaining.length,0)
let halt=false
async function run({model,id,prompt}){
  let v
  for(let n=0;n<3;n++){
    try{v=await backend(model,prompt);break}
    catch(e){
      if(halt||n===2||/^HTTP 4(?!29)/.test(e.message)){halt=true;throw Error('Transport interrupted')}
      await new Promise(ok=>setTimeout(ok,(n+1)*2000))
    }
  }
  const x={model,id,text:clean(v.text,false),input:v.input,output:v.output}
  appendFileSync(file,JSON.stringify(x)+'\n')
  calls.set(id,x)
  if(calls.size%400===0)console.log(calls.size,'responses')
}
await Promise.all(models.slice(0,3).map(async m=>{
  const todo=remaining.filter(q=>q.model===m)
  const worker=async()=>{while(todo.length&&!halt)await run(todo.shift())}
  await Promise.all([worker(),worker()])
}))
assert.equal(calls.size,prompts.length)
const scores=jobs.map(({t,x,node,arm,q})=>{
  const v=calls.get(q.id)
  assert.ok(v.model===q.model&&v.text===clean(v.text,false))
  const pred=answer(t,v.text)
  return [t.repo,x.id,node,arm,q.id,pred,x.target,+!!pred,+(pred===x.target),v.input,v.output].join(',')
})
const csv='repo,task,node,arm,request,pred,target,valid,ok,input,output\n'+scores.join('\n')+'\n'
if(live&&!existsSync(path('ablate.csv')))writeFileSync(path('ablate.csv'),csv)
assert.equal(hash(readFileSync(path('ablate.csv'),'utf8').replaceAll('\r\n','\n')),hash(csv))
const check={config:hash(config),scores:hash(csv),calls:hash([...calls.values()]),count:calls.size}
if(live&&!existsSync(path('ablate-audit.json')))writeFileSync(path('ablate-audit.json'),JSON.stringify(check,null,2)+'\n')
assert.deepEqual(read('ablate-audit.json'),check)
console.log('Verified',jobs.length,'diagnostic records')
