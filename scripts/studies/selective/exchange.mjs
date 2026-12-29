// Real, isolated MCP exchange. Simulated faults are downstream interventions only.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import assert from 'node:assert/strict'
import { publish } from '../chronicle/exchange.mjs'
import { hash } from '../science/design.mjs'

const root=resolve('.work/study54')
const file=k=>join(root,k)
const source=JSON.parse(readFileSync(file('senders.json')))
const inputs=JSON.parse(readFileSync(new URL('inputs.json',import.meta.url))).sources
assert.deepEqual(Object.keys(source),Object.keys(inputs).filter(k=>inputs[k].ids))
const ledger=file('receipts.jsonl'), seen=new Map(), jobs=[]
if(existsSync(ledger)) {
  for (const s of readFileSync(ledger,'utf8').trim().split(/\r?\n/)) {
    const row=JSON.parse(s)
    seen.set(row.id,row)
  }
}
for(const [name,streams] of Object.entries(source)) {
  assert.equal(streams.length,3)
  streams.forEach((rows,i)=>{
    for(let j=0;j<rows.length;j+=44) {
      const payload='UCR training reviews. Node,slot,guess,class. '+rows.slice(j,j+44).map(row=>row.join(',')).join('|')
      assert.ok(payload.length<=640)
      const id=hash(['aen54',name,inputs[name].hashes[0],i,j,payload])
      jobs.push({id,name,i,payload})
    }
  })
}
const pending=jobs.filter(j=>!seen.has(j.id))
async function worker() {
  while(pending.length) {
    const {id,payload}=pending.shift()
    const result=await publish(root,id,payload,{family:'data-analysis',tag:'selective-review'})
    assert.equal(result.advice,payload)
    appendFileSync(ledger,JSON.stringify(result)+'\n',{flush:true})
    seen.set(id,result)
    if(seen.size%16===0) console.log('Returned',seen.size)
  }
}
await Promise.all([worker(),worker(),worker()])
const back=Object.fromEntries(Object.keys(source).map(k=>[k,[[],[],[]]]))
let records=0, bytes=0
const details=[]
for(const {id,name,i,payload} of jobs) {
  const row=seen.get(id)
  assert.ok(row.advice===payload && row.digest && row.recipeHash && row.level==='H0' && row.revision===1)
  const items=Array.from(row.advice.matchAll(/(\d+),(\d+),(\d+),(\d+)/g),m=>m.slice(1).map(Number))
  back[name][i].push(...items)
  records+=items.length
  bytes+=Buffer.byteLength(row.advice)
  details.push([id,row.digest,row.recipeHash])
}
assert.deepEqual(back,source)
const seal={records,bytes,batches:jobs.length,readback:hash(back),ids:hash(jobs.map(j=>j.id)),seal:hash(details)}
const path=new URL('exchange.json',import.meta.url)
if(process.argv.includes('--record')) writeFileSync(path,JSON.stringify(seal,null,2)+'\n',{flag:'wx'})
else {
  const old=JSON.parse(readFileSync(path))
  for(const k of ['records','bytes','batches','readback','ids']) assert.equal(seal[k],old[k])
}
writeFileSync(file('back.json'),JSON.stringify(back))
console.log(seal)
