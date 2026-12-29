// Adapted from ../writers/exchange.mjs. Each H0 packet carries one anonymous sender's 24 predictions and subsequent training corrections.
import {appendFileSync,existsSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {publish} from '../chronicle/exchange.mjs'
const sha = data=>createHash('sha256').update(data).digest('hex')
const root=resolve('.work/study53')
const meta=JSON.parse(readFileSync(new URL('inputs.json',import.meta.url)))
const data=readFileSync(join(root,'proposal.bin'))
assert.equal(data.length,90*24*2)
const ledger=join(root,'receipts.jsonl')
const seen=new Map(),jobs=[]
if(existsSync(ledger)) {
  for(const line of readFileSync(ledger,'utf8').split(/\r?\n/).filter(Boolean)) {
    const entry=JSON.parse(line)
    seen.set(entry.id,entry)
  }
}
for(let node=0;node<90;node++) {
  const first=node*24
  const rows=Array.from({length:24},(_,i)=>first+i)
  const fmt=(n,width)=>String(n).padStart(width,'0')
  const payload='ISOLET training slot, initial guess and later class. '+
    rows.map(j=>fmt(j,5)+','+fmt(data[2*j],2)+','+fmt(data[2*j+1],2)).join('|')
  assert.equal(payload.length,53+24*11+23)
  const id=sha(JSON.stringify(['delay53',meta.history,node,payload]))
  jobs.push({id,node,payload})
}
const todo=jobs.filter(j=>!seen.has(j.id))
async function worker() {
  while(todo.length) {
    const {id,payload}=todo.shift()
    const {advice,digest,recipeHash,level,revision}=await publish(root,id,payload,
      {family:'data-analysis',tag:'speech-review'})
    assert.equal(advice,payload)
    const entry={id,advice,digest,recipeHash,level,revision}
    appendFileSync(ledger,JSON.stringify(entry)+'\n',{flush:true})
    seen.set(id,entry)
    if(seen.size%64===0) console.log('Recovered',seen.size)
  }
}
await Promise.all(Array.from({length:4},worker))
const hashes=[],readback=Buffer.alloc(90*24*2)
let bytes=0
for(const {id,node,payload} of jobs) {
  const item=seen.get(id)
  assert.ok(item.advice===payload && item.digest && item.recipeHash && item.level==='H0' && item.revision===1)
  const refs=Array.from(item.advice.matchAll(/(\d{5}),(\d{2}),(\d{2})/g),m=>[Number(m[1]),Number(m[2]),Number(m[3])])
  assert.equal(refs.length,24)
  refs.forEach(([j,c,y],i)=>{
    assert.equal(j,node*24+i)
    assert.equal(c,data[2*j])
    assert.equal(y,data[2*j+1])
    readback[2*j]=c
    readback[2*j+1]=y
  })
  hashes.push([id,item.digest,item.recipeHash])
  bytes+=Buffer.byteLength(item.advice)
}
const summary={packets:jobs.length,records:readback.length/2,bytes,
  senders:sha(JSON.stringify(jobs.map(x=>x.id))),verified:sha(readback),receipts:sha(JSON.stringify(hashes))}
const dest=new URL('exchange.json',import.meta.url)
if(process.argv.includes('--record')) writeFileSync(dest,JSON.stringify(summary,null,2)+'\n',{flag:'wx'})
else {
  const frozen=JSON.parse(readFileSync(dest))
  for(const k of ['packets','records','bytes','senders','verified']) assert.equal(summary[k],frozen[k])
}
writeFileSync(join(root,'readback.bin'),readback)
console.log(summary)
