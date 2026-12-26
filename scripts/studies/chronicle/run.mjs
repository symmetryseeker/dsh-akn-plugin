import {appendFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {models,hosts,hash,archive,historyJobs,root,lines,path,input,cleanLessons,parseLetters} from './common.mjs'
import * as tr from '../coevolution/transport.mjs'
import * as bridge from '../science/hosts.mjs'

const [phase,idx,base]=process.argv.slice(2)
const i=Number(idx)
assert.ok(['source','test'].includes(phase)&&Number.isInteger(i)&&hosts[i])
const jlist=phase==='source'?historyJobs(archive()):(await import('./route.mjs')).loadTest()
const jobs=jlist.filter(j=>j.node===i)
const keyOf=j=>hash([models[i],input(j.task,j.note,i)])
const backend=i===3?null:tr.backend(base)
const file=phase+'-'+i+'.jsonl'
const calls=new Map(lines(file).map(r=>[r.key,r]))
const pending=[...new Map(jobs.map(j=>[keyOf(j),j])).values()].filter(j=>!calls.has(keyOf(j)))
  .sort((a,b)=>hash('order'+a.id).localeCompare(hash('order'+b.id)))
console.log(phase,hosts[i],jobs.length,'planned,',pending.length,'pending')
let stopped=false
async function invoke(j){
  const {task,note,id}=j
  const text=input(task,note,i)
  const key=keyOf(j)
  for(let k=0;k<4;k++){
    const start=Date.now()
    let r,route
    try{
      if(i===3){
        r=await tr.codex(root,text)
        assert.ok(!r.tools)
        route='native'
      }else{
        let failure
        const result=await bridge.run(hosts[i],task,async(_,e)=>{
          if(note&&e.calls===1)return {note}
          if((note&&!e.received)||e.calls!==(note?2:1))throw Error('unconfirmed')
          try{r=await backend(models[i],text)}catch(err){failure=err;throw err}
          return r.text||'EMPTY_RESPONSE'
        })
        if(failure)throw failure
        if(!r||!result.match||result.received!==!!note)throw Error('Unconfirmed delivery')
        route=result.route
      }
    }catch(err){
      const reason=/^(HTTP \d{3}|CLI incomplete|CLI start|Unconfirmed delivery)$/.test(err.message)?err.message:'transport'
      appendFileSync(path('errors-'+i+'.jsonl'),JSON.stringify({id,key,reason})+'\n')
      if(k===3||stopped||/^HTTP 4(?!29)/.test(reason)){stopped=true;throw Error(id+' '+reason)}
      await new Promise(ok=>setTimeout(ok,1900*(k+1)))
      continue
    }
    const answer=phase==='source'?cleanLessons(r.text,j.group):parseLetters(r.text)
    const record={id,key,route,answer,input:r.input,output:r.output,ms:Date.now()-start,received:!!note}
    appendFileSync(path(file),JSON.stringify(record)+'\n')
    calls.set(key,record)
    if(calls.size%10===0)console.log(hosts[i],calls.size,'responses')
    return
  }
}
if(i!==3)await bridge.start()
const work=async()=>{while(!stopped&&pending.length)await invoke(pending.shift())}
try{await Promise.all(Array.from({length:[2,2,1,3][i]},work))}finally{if(i!==3)bridge.stop()}
assert.ok(jobs.every(j=>calls.has(keyOf(j))))
console.log('VERIFIED',phase,hosts[i],calls.size)
