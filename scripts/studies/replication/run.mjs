// Bounded, restartable acquisition. API keys are read only by the backend.
import assert from 'node:assert/strict'
import {appendFileSync,writeFileSync,unlinkSync,readFileSync,existsSync,mkdtempSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {hosts,models,hash,historyJobs,testJobs,lines,file,logName,verify,plan,read} from './jobs.mjs'
import {parse} from './prompts.mjs'
import * as tr from '../coevolution/transport.mjs'
import * as bridge from '../science/hosts.mjs'

const [phase,node,end,base]=process.argv.slice(2)
const i=Number(node),until=Number(end)
assert.ok(['history','test'].includes(phase)&&Number.isInteger(i)&&hosts[i])
assert.ok(Number.isInteger(until)&&until>=1&&until<=28)
const jobs=phase==='history'?historyJobs(i,until):testJobs(i,until)
if(phase==='test'){
  const pin=JSON.parse(readFileSync(new URL('./test-seal.json',import.meta.url)))
  assert.equal(pin.schedule,plan.schedule)
  assert.equal(hash(read('sealed.json')),pin.seal)
  assert.equal(hash(testJobs(i).map(j=>[j.id,j.key,j.arms])),pin.requests[i])
}
const backend=i===3?null:tr.backend(base)
const temp=i===3?mkdtempSync(join(tmpdir(),'aen13-native-')):null
const lock=file(phase+'-'+i+'.lock')
const log=logName(phase,i)
const errors=phase+'-errors-'+i+'.jsonl'
const emit=(name,r)=>appendFileSync(file(name),JSON.stringify(r)+'\n',{flush:true})
const message=x=>/^HTTP \d{3}$|^Unconfirmed delivery$|^CLI (incomplete|start)$/.test(x?.message)?x.message:'transport'
const prefix={node:i,model:models[i]}
let stopped=false,consecutive=0,done=0

async function send(j){
  if(i===3){
    const r=await tr.codex(temp,j.text)
    if(r.tools)throw Error('Unconfirmed delivery')
    return {r,route:'native'}
  }
  let r,failure
  const v=await bridge.run(hosts[i],j.task,async(_,e)=>{
    if(j.note&&e.calls===1)return {note:j.note}
    if((j.note&&!e.received)||e.calls!==(j.note?2:1))throw Error('Unconfirmed delivery')
    try{r=await backend(models[i],j.text)}catch(err){failure=err;throw err}
    return r.text||'EMPTY_RESPONSE'
  })
  if(failure)throw failure
  if(!r||!v.match||v.received!==!!j.note)throw Error('Unconfirmed delivery')
  return {r,route:v.route}
}
async function execute(j,startAt){
  const meta={...prefix,id:j.id,key:j.key}
  for(let attempt=startAt;attempt<=4;attempt++){
    if(stopped||existsSync(file('PAUSE')))return
    const start=Date.now()
    let result
    try{result=await send(j)}catch(err){
      const reason=message(err)
      const blocked=/^HTTP 4(?!29)|CLI start/.test(reason)
      emit(errors,{...meta,attempt,reason,blocked,ms:Date.now()-start})
      if(blocked){stopped=true;console.log('Paused for configuration',reason);return}
      if(attempt<4){
        await new Promise(ok=>setTimeout(ok,(reason==='HTTP 429'?15000:2000)*attempt))
        continue
      }
    }
    const row={...meta,attempt,ms:Date.now()-start,answer:result?parse(result.r.text):-2,
      route:result?.route??null,received:!!result&&!!j.note,
      input:result?.r.input??null,output:result?.r.output??null}
    verify(row,j)
    emit(log,row)
    consecutive=result?0:consecutive+1
    if(consecutive>=2){stopped=true;console.log('Circuit open after repeated transport exhaustion')}
    if(++done%64===0)console.log(phase,hosts[i],done,'recorded')
    return
  }
}
writeFileSync(lock,String(process.pid),{flag:'wx'})
let started=false
try{
  const map=new Map(jobs.map(j=>[j.id,j]))
  const seen=new Set()
  for(const r of lines(log)){
    assert.ok(map.has(r.id)&&!seen.has(r.id),'Unexpected result in ledger')
    verify(r,map.get(r.id))
    seen.add(r.id)
  }
  const retries=new Map()
  for(const r of lines(errors)){
    assert.equal(r.key,map.get(r.id)?.key)
    if(!r.blocked){
      assert.equal(r.attempt,(retries.get(r.id)??0)+1)
      retries.set(r.id,r.attempt)
    }
  }
  const todo=jobs.filter(j=>!seen.has(j.id))
  assert.ok(todo.every(j=>(retries.get(j.id)??0)<4),'Unresolved last attempt, audit ledger before resuming')
  done=seen.size
  console.log(phase,hosts[i],until,'pools,',todo.length,'pending')
  if(i!==3){await bridge.start();started=true}
  // Preserve per-query order. Concurrent workers always handle different queries.
  const groups=new Map()
  for(const j of todo){
    if(!groups.has(j.uid))groups.set(j.uid,[])
    groups.get(j.uid).push(j)
  }
  const queue=[...groups.values()]
  const worker=async()=>{
    while(!stopped&&queue.length&&!existsSync(file('PAUSE'))){
      const group=queue.shift()
      for(const j of group)await execute(j,1+(retries.get(j.id)??0))
    }
  }
  const pool=await Promise.allSettled(Array.from({length:[2,2,1,3][i]},()=>worker().catch(e=>{stopped=true;throw e})))
  for(const p of pool)if(p.status==='rejected')throw p.reason
  if(stopped||done!==jobs.length)process.exitCode=2
  console.log(phase,hosts[i],done,'of',jobs.length,'recorded')
}finally{
  if(started)bridge.stop()
  unlinkSync(lock)
}
