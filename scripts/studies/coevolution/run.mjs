import {existsSync,readFileSync,writeFileSync,mkdirSync,appendFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
import {hash,models,split} from './benchmark.mjs'
import {allowed,manifest,order,native} from './policy.mjs'
import {experiment} from './experiment.mjs'

const [mode,data='.work/study03',dir='.work/study04',base]=process.argv.slice(2)
const live=mode==='live'
assert.ok(live||mode==='verify')
const sets=split(data)
const tr=live?await import('./transport.mjs'):null
const query=live?tr.backend(base):null
const file=name=>join(dir,name)
const read=name=>JSON.parse(readFileSync(file(name),'utf8'))
const log=(name,x)=>appendFileSync(file(name),JSON.stringify(x)+'\n')
const records=name=>existsSync(file(name))?readFileSync(file(name),'utf8').split('\n').filter(Boolean).map(JSON.parse):[]
const frozen=(name,x)=>{
  if(!existsSync(file(name))&&live)writeFileSync(file(name),JSON.stringify(x,null,2)+'\n',{flag:'wx'})
  assert.deepEqual(read(name),x)
}
const progress=s=>console.log(new Date().toISOString().slice(11,19),s)
if(live)mkdirSync(dir,{recursive:true})
const source=Object.fromEntries(['benchmark','policy','experiment','run','transport'].map(k=>
  [k,hash(readFileSync(new URL(k+'.mjs',import.meta.url),'utf8').replaceAll('\r\n','\n'))]))
const config={...manifest(sets),source}
if(live&&!existsSync(file('plan.json'))){
  assert.ok(!existsSync(file('calls.jsonl')))
  frozen('plan.json',{config,start:new Date().toISOString(),version:tr.version(),endpoint:new URL(base).hostname})
}
const meta=read('plan.json')
assert.deepEqual(config,meta.config)
if(live)assert.ok(meta.version===tr.version()&&meta.endpoint===new URL(base).hostname)
const index=name=>{
  const rows=records(name),m=new Map(rows.map(x=>[x.id,x]))
  assert.equal(m.size,rows.length)
  return m
}
const calls=index('calls.jsonl'),receipts=index('receipts.jsonl')
assert.ok(![...calls.values()].some(x=>x.phase==='test')||existsSync(file('frozen.json')))
const used=new Set(),transferred=new Set()
let halted=false,locked=false
const wait=ms=>new Promise(done=>setTimeout(done,ms))
async function collect(job,phase){
  const {id,model,prompt,kind}=job
  assert.ok(live&&!halted&&locked===(phase==='test'))
  const start=Date.now()
  const errors=[]
  for(let attempt=0;attempt<3;attempt++){
    let result
    try{result=model===native?await tr.codex(dir,prompt):await query(model,prompt)}
    catch(e){
      const msg=/^HTTP \d{3}$|^CLI (start|incomplete)$/.test(e.message)?e.message:'transport'
      errors.push(msg)
      if(attempt===2||/^HTTP 4(?!29)/.test(msg)||halted){halted=true;throw Error(model+' '+msg)}
      await wait(1500*(attempt+1))
      continue
    }
    const {text,input,output,tools=false}=result
    const safe=kind==='write'?allowed(text):/^[DFR]:[A-Z0-9,\s]{1,230}$/i.test(text)
    const row={id,model,kind,phase,text:safe?text:'',input,output,tools,errors,ms:Date.now()-start}
    log('calls.jsonl',row)
    calls.set(id,row)
    if(calls.size%200===0)progress('unique calls '+calls.size)
    return
  }
}
const pool=async(items,limit,fn)=>{
  const queue=items.slice()
  await Promise.all(Array.from({length:limit},async()=>{
    while(queue.length&&!halted)await fn(queue.shift())
  }))
}
const unique=jobs=>[...new Map(jobs.map(x=>[x.id,x])).values()].sort((a,b)=>order(a.id,b.id))
const io={
  progress,
  get(id){assert.ok(used.has(id));return calls.get(id).text},
  receive(id){assert.ok(transferred.has(id));return receipts.get(id).advice},
  async batch(phase,raw){
    const jobs=unique(raw),missing=jobs.filter(x=>!calls.has(x.id))
    progress(phase+' '+missing.length+' new / '+jobs.length+' unique / '+raw.length+' scheduled')
    if(!live)assert.equal(missing.length,0)
    await Promise.all([...models,native].map(model=>pool(missing.filter(x=>x.model===model),2,x=>collect(x,phase))))
    for(const {id,model,kind} of jobs){
      const x=calls.get(id)
      assert.ok(x&&x.model===model&&x.kind===kind&&(!x.tools||!x.text))
      assert.ok(used.has(id)||x.phase===phase)
      assert.ok(!x.text||(kind==='write'?allowed(x.text):/^[DFR]:[A-Z0-9,\s]{1,230}$/i.test(x.text)))
      used.add(id)
    }
  },
  async transfer(raw){
    const jobs=unique(raw)
    const missing=jobs.filter(x=>!receipts.has(x.id))
    progress('AEN H0 '+missing.length+' new / '+raw.length+' eligible')
    if(!live)assert.equal(missing.length,0)
    await pool(missing,2,async({id,i,tip})=>{
      const r=await tr.publish(dir,id,i,tip)
      log('receipts.jsonl',r)
      receipts.set(id,r)
    })
    for(const {id,tip} of jobs){
      const x=receipts.get(id)
      assert.ok(x.advice===tip&&x.level==='H0'&&x.revision===1&&x.experienceId&&x.digest&&x.recipeHash)
      transferred.add(id)
    }
  },
  lock(states){
    frozen('frozen.json',{configHash:hash(config),states})
    progress('locked '+hash(states))
    locked=true
  }
}
const {rows}=await experiment(sets,io)
assert.equal(used.size,calls.size)
assert.equal(transferred.size,receipts.size)
const csv=[Object.keys(rows[0]).join(','),...rows.map(x=>Object.values(x).join(','))].join('\n')+'\n'
if(live&&!existsSync(file('scores.csv')))writeFileSync(file('scores.csv'),csv)
assert.equal(hash(readFileSync(file('scores.csv'),'utf8').replaceAll('\r\n','\n')),hash(csv))
frozen('audit.json',{scores:hash(csv),records:rows.length,calls:used.size,receipts:transferred.size,
  hashes:Object.fromEntries(['plan.json','calls.jsonl','receipts.jsonl','frozen.json'].map(k=>[k,hash(readFileSync(file(k),'utf8').replaceAll('\r\n','\n'))]))})
progress('verified '+rows.length+' scores from '+used.size+' calls')
