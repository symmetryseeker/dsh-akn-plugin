// Prespecified sampling sensitivity. Same frozen decisions, two fresh solver draws.
// The original single-draw comparison remains the primary result.
import {existsSync,appendFileSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {hash,query,models,answer,clean,panelHash} from './design.mjs'
import assert from 'node:assert/strict'
const [mode,dir='.work/study06',base]=process.argv.slice(2)
const live=mode==='live'
assert.ok(['plan','verify','live'].includes(mode))
const path=k=>join(dir,k)
const read=k=>JSON.parse(readFileSync(path(k),'utf8'))
const source=hash(readFileSync(new URL('./repeat.mjs',import.meta.url),'utf8').replaceAll('\r\n','\n'))
const plan=read('plan.json')
const arms=['local','mesh','pool','direct']
const config={plan:hash(plan),source,arms,models:models.slice(0,3),draws:[1,2],goal:'Two additional matched inferences per distinct Qwen prompt. Keep the original frozen histories. Report each draw and the three-draw average, never select the best answer.'}
if(mode==='plan'&&!existsSync(path('repeat-plan.json'))){
  assert.ok(!existsSync(path('frozen.json'))&&!existsSync(path('scores.csv')))
  writeFileSync(path('repeat-plan.json'),JSON.stringify({created:new Date().toISOString(),config},null,2)+'\n',{flag:'wx'})
}
assert.deepEqual(read('repeat-plan.json').config,config)
if(mode==='plan'){console.log('Frozen repeat design',hash(config));process.exit(0)}
const tr=live?await import('../coevolution/transport.mjs'):null
const backend=live?tr.backend(base):null
if(live)assert.equal(new URL(base).hostname,plan.host)
const frozen=read('frozen.json')
assert.equal(frozen.config,hash(plan.config))
assert.equal(hash(readFileSync(path('panel.json'),'utf8')),panelHash)
const panel=read('panel.json')
const packets=new Map(frozen.lineage.map(x=>[x.digest,x]))
const samples=frozen.assignments.filter(x=>x.node<3&&arms.includes(x.arm)).map(row=>{
  const t=panel.find(t=>t.repo===row.repo),x=t.test.find(x=>x.id===row.task)
  const input=row.inputs.map(c=>{
    const p=packets.get(c.digest)
    assert.ok(p.owner<3&&p.tasks[c.index]===c.task)
    return {text:p.tip.split(' | ')[c.index]}
  })
  const q=query(t,x,row.node,input,false)
  assert.equal(row.request,q.id)
  return {row,q,x,t}
})
assert.equal(samples.length,2592)
const prompts=[...new Map(samples.map(x=>[x.q.id,x.q])).values()]
const ledger=path('repeats.jsonl')
const history=existsSync(ledger)?readFileSync(ledger,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[]
const index=new Map(history.map(x=>[x.draw+'/'+x.id,x]))
assert.equal(index.size,history.length)
let halted=false
async function collect(q,draw){
  const {id,prompt,model}=q
  let v
  for(let n=0;n<3;n++){
    try{v=await backend(model,prompt);break}
    catch(e){
      if(n===2||/^HTTP 4(?!29)/.test(e.message)||halted){halted=true;throw Error('Transport failed: '+model)}
      await new Promise(ok=>setTimeout(ok,2000*(n+1)))
    }
  }
  const x={id,draw,model,text:clean(v.text,false),input:v.input,output:v.output}
  appendFileSync(ledger,JSON.stringify(x)+'\n')
  index.set(draw+'/'+id,x)
  if(index.size%600===0)console.log('repeated',index.size)
}
const scores=[]
for(const draw of config.draws){
  const missing=prompts.filter(q=>!index.has(draw+'/'+q.id)).sort((a,b)=>hash([draw,a.id]).localeCompare(hash([draw,b.id])))
  if(!live)assert.equal(missing.length,0)
  console.log('draw',draw,missing.length,'new /',prompts.length,'unique')
  await Promise.all(config.models.map(async model=>{
    const work=missing.filter(q=>q.model===model)
    const worker=async()=>{while(work.length&&!halted)await collect(work.shift(),draw)}
    await Promise.all([worker(),worker()])
  }))
  for(const {row,q,x,t} of samples){
    const v=index.get(draw+'/'+q.id)
    assert.ok(v&&v.model===q.model&&clean(v.text,false)===v.text)
    const pred=answer(t,v.text)
    scores.push([row.repo,row.task,row.node,row.arm,q.id,draw,pred,x.target,+!!pred,+(x.target===pred)].join(','))
  }
}
assert.equal(index.size,config.draws.length*prompts.length)
const csv='repo,task,node,arm,request,draw,pred,target,valid,ok\n'+scores.join('\n')+'\n'
if(live&&!existsSync(path('repeats.csv')))writeFileSync(path('repeats.csv'),csv)
assert.equal(hash(readFileSync(path('repeats.csv'),'utf8').replaceAll('\r\n','\n')),hash(csv))
const audit={count:index.size,hash:hash([...index.values()]),scores:hash(csv),config:hash(config),frozen:hash(frozen)}
if(live&&!existsSync(path('repeat-audit.json')))writeFileSync(path('repeat-audit.json'),JSON.stringify(audit,null,2)+'\n')
assert.deepEqual(read('repeat-audit.json'),audit)
console.log('verified',index.size,'additional responses')
