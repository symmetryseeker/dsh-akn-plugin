import assert from 'node:assert/strict'
import {readFileSync,appendFileSync,existsSync,writeFileSync} from 'node:fs'
import {hash,hosts,models,panelHash,checkPacket,datasets,parse,sender,solve,reflect,withNote} from './design.mjs'
import * as bridge from './hosts.mjs'
import * as tr from '../coevolution/transport.mjs'
import {publish} from './exchange.mjs'
const [stage,base]=process.argv.slice(2)
assert.ok(['practice','validate','test','single'].includes(stage))
const single=stage==='single'
const logName=single?'single.jsonl':'calls.jsonl'
const root='.work/study10'
const file=name=>root+'/'+name
const read=name=>readFileSync(file(name),'utf8')
assert.equal(hash(read('panel.json')),panelHash)
const panel=JSON.parse(read('panel.json'))
const backend=tr.backend(base)
const from=name=>existsSync(file(name))?read(name).trim().split('\n').filter(Boolean).map(JSON.parse):[]
const calls=new Map(from('calls.jsonl').concat(single?from(logName):[]).map(r=>[r.id,r]))
const receipts=new Map(from('receipts.jsonl').map(r=>[r.id,r]))
const record=(name,x)=>appendFileSync(file(name),JSON.stringify(x)+'\n')
const clock=()=>new Date().toISOString().slice(11,19)
let stopped=false
async function invoke(id,i,prompt,note='',advice=false){
  const q=withNote(prompt,note,i)
  const key=hash([hosts[i],models[i],q])
  if(calls.has(id)){
    const row=calls.get(id)
    assert.equal(row.key,key)
    return row.answer
  }
  for(let n=0;n<3;n++){
    const start=Date.now()
    try{
      let r,complete
      if(i===3){
        r=await tr.codex(root,q)
        assert.ok(!r.tools)
        complete={route:'native',received:!!note,match:true}
      }else{
        let error
        complete=await bridge.run(hosts[i],prompt,async(_,e)=>{
          if(note&&e.calls===1)return {note}
          if((note&&!e.received)||e.calls!==(note?2:1))throw Error('Unexpected session')
          try{r=await backend(models[i],q)}catch(err){error=err;throw err}
          return r.text||'EMPTY_RESPONSE'
        })
        if(error)throw error
        if(!r||!complete.match||complete.received!==!!note) {
          console.log(id,JSON.stringify({...complete,text:undefined}),r?.text.length)
          throw Error('Session did not echo the final output')
        }
      }
      const method=r.text.replace(/[\u2018\u2019]/g,"'").replace(/[\u2013\u2014]/g,'-').replace(/\s+/g,' ').trim()
      const answer=advice?(checkPacket(method)?method:''):single?(/^[A-D]$/.test(r.text.trim())?r.text.trim():'-'):parse(r.text)
      const row={id,key,answer,route:complete.route,received:complete.received,input:r.input,output:r.output,
        ms:Date.now()-start,retries:n}
      record(logName,row)
      calls.set(id,row)
      if(calls.size%16===0||advice)console.log(clock(),calls.size,id,advice?!!answer:'')
      return answer
    }catch(e){
      const what=/^HTTP \d{3}|^CLI |^Session /.test(e.message)?e.message:'transport'
      console.log(clock(),id,what)
      if(n===2||stopped||/^HTTP 4(?!29)/.test(what)){stopped=true;throw Error(id+' failed')}
      await new Promise(ok=>setTimeout(ok,2000*(n+1)))
    }
  }
}
async function practice(ds,i){
  const prefix=[ds,i,'train'].join('/')
  const examples=panel[ds].train.slice(16*i,16*(i+1))
  let answers=''
  for(let k=0;k<2;k++)answers+=await invoke(prefix+'/'+k,i,solve(examples.slice(k*8,k*8+8)))
  const tip=await invoke(prefix+'/advice',i,reflect(examples,answers),'',true)
  const id=hash([prefix,tip])
  if(!receipts.has(id)){
    const entry=tip?await publish(root,id,tip):{id,advice:''}
    record('receipts.jsonl',entry)
    receipts.set(id,entry)
  }
}
function getNote(ds,i){
  const prefix=[ds,i,'train'].join('/')
  const tip=calls.get(prefix+'/advice').answer
  const entry=receipts.get(hash([prefix,tip]))
  assert.equal(entry.advice,tip)
  if(tip)assert.ok(checkPacket(tip)&&entry.level==='H0'&&entry.digest&&entry.recipeHash)
  return tip
}
async function run(i){
  if(stage==='practice')return Promise.all(datasets.map(ds=>practice(ds,i)))
  const split=stage==='validate'?'validation':'test'
  if(stage==='test'||single){
    const lock=JSON.parse(read('lock.json'))
    assert.equal(lock.receipts,hash(read('receipts.jsonl')))
    assert.equal(lock.validation,hash([...calls.values()].filter(x=>!x.id.includes('/test/')&&!x.id.includes('/single/'))))
  }
  const jobs=[]
  if(single){
    const {singleJobs}=await import('./single.mjs')
    for(const job of singleJobs(read('extra.json'),JSON.parse(read('lock.json')),getNote)){
      if(job.i===i) jobs.push({id:job.id,ask:()=>invoke(job.id,i,job.prompt,job.note)})
    }
  }
  for(const ds of (single?[]:datasets)){
    const hints={self:getNote(ds,i),peer:getNote(ds,sender(ds,i)),none:''}
    const source=panel[ds][split]
    for(let k=0;k<source.length;k+=8)for(const arm of (split==='test'?['none','self','peer']:['self','peer'])){
      const id=[ds,i,split,arm,k/8].join('/')
      jobs.push({id,ask:()=>invoke(id,i,solve(source.slice(k,k+8)),hints[arm])})
    }
  }
  jobs.sort((a,b)=>hash('order/'+a.id).localeCompare(hash('order/'+b.id)))
  const work=async()=>{while(!stopped&&jobs.length)await jobs.shift().ask()}
  await Promise.all(Array.from({length:i===3?3:single&&i===2?1:2},work))
}
await bridge.start()
const selected=process.env.STUDY_NODE
try{await Promise.all(hosts.map((_,i)=>selected!==undefined && String(i)!==selected?null:run(i)))}finally{bridge.stop()}
assert.ok(!stopped)
console.log('COMPLETE',stage,calls.size,receipts.size)
