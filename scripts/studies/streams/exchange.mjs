// Adapted from ../writers/exchange.mjs. Each H0 packet carries one anonymous sender's 32 second-pass training references.
import {appendFileSync,existsSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {publish} from '../chronicle/exchange.mjs'
const sha = data=>createHash('sha256').update(data).digest('hex')
const root=resolve('.work/study49')
const meta=JSON.parse(readFileSync(new URL('inputs.json',import.meta.url)))
const data=readFileSync(join(root,'history.bin'))
assert.equal(sha(data),meta.historySHA256)
const ledger=join(root,'receipts.jsonl')
const seen=new Map(),jobs=[]
if(existsSync(ledger)) {
  for(const line of readFileSync(ledger,'utf8').split(/\r?\n/).filter(Boolean)) {
    const entry=JSON.parse(line)
    seen.set(entry.id,entry)
  }
}
for(let node=0;node<100;node++) {
  const first=node*64+32
  const rows=Array.from({length:32},(_,i)=>first+i)
  const fmt=(n,width)=>String(n).padStart(width,'0')
  const payload='Federated EMNIST training slot and reviewed class. '+
    rows.map(j=>fmt(j,5)+','+fmt(data[785*j+784],2)).join('|')
  assert.equal(payload.length,51+32*8+31)
  const id=sha(JSON.stringify(['streams49',meta.historySHA256,node,payload]))
  jobs.push({id,node,payload})
}
const todo=jobs.filter(j=>!seen.has(j.id))
async function worker() {
  while(todo.length) {
    const {id,payload}=todo.shift()
    const {advice,digest,recipeHash,level,revision}=await publish(root,id,payload,
      {family:'data-analysis',tag:'stream-review'})
    assert.equal(advice,payload)
    const entry={id,advice,digest,recipeHash,level,revision}
    appendFileSync(ledger,JSON.stringify(entry)+'\n',{flush:true})
    seen.set(id,entry)
    if(seen.size%64===0) console.log('Recovered',seen.size)
  }
}
await Promise.all(Array.from({length:4},worker))
const hashes=[],readback=Buffer.alloc(100*32)
let bytes=0
for(const {id,node,payload} of jobs) {
  const item=seen.get(id)
  assert.ok(item.advice===payload && item.digest && item.recipeHash && item.level==='H0' && item.revision===1)
  const refs=Array.from(item.advice.matchAll(/(\d{5}),(\d{2})/g),m=>[Number(m[1]),Number(m[2])])
  assert.equal(refs.length,32)
  refs.forEach(([j,c],i)=>{
    assert.equal(j,node*64+32+i)
    assert.equal(c,data[j*785+784])
    readback[node*32+i]=c
  })
  hashes.push([id,item.digest,item.recipeHash])
  bytes+=Buffer.byteLength(item.advice)
}
const summary={packets:jobs.length,records:readback.length,bytes,
  senders:sha(JSON.stringify(jobs.map(x=>x.id))),verified:sha(readback),receipts:sha(JSON.stringify(hashes))}
const dest=new URL('exchange.json',import.meta.url)
if(process.argv.includes('--record')) writeFileSync(dest,JSON.stringify(summary,null,2)+'\n',{flag:'wx'})
else {
  const frozen=JSON.parse(readFileSync(dest))
  for(const k of ['packets','records','bytes','senders','verified']) assert.equal(summary[k],frozen[k])
}
writeFileSync(join(root,'readback.bin'),readback)
console.log(summary)
