import {readFileSync,writeFileSync,appendFileSync,existsSync} from 'node:fs'
import {gzipSync,gunzipSync} from 'node:zlib'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
import {publish} from '../chronicle/exchange.mjs'
import {hash} from '../science/design.mjs'
import {sender,input,list} from './arrays.mjs'

const root=resolve('.work/study57'),ledger=resolve(root,'receipts.jsonl')
const seen=new Map(),jobs=[],sent={},got={}
if(existsSync(ledger))for(const row of readFileSync(ledger,'utf8').trim().split('\n').filter(Boolean)){
  const r=JSON.parse(row)
  seen.set(r.id,r)
}
const fmt=x=>String(x).padStart(2,'0')
for(const [name,spec] of Object.entries(input.meta)){
  sent[name]=sender(name)
  got[name]=list(48,()=>[[],[],[]])
  for(let i=0;i<48;i+=4)for(let s=0;s<3;s++){
    const prefix='Queue '+name+' source '+s+' pools '+fmt(i)+'-'+fmt(i+3)+'. Guess and review. '
    const body=sent[name].slice(i,i+4).map(rows=>rows[s].map(([g,y])=>fmt(g)+fmt(y)).join('|')).join('/')
    const payload=prefix+body,id=hash(['aen57',spec.hashes.x,spec.hashes.y,payload])
    jobs.push({id,payload,prefix,name,i,s})
  }
}
const pending=jobs.filter(r=>!seen.has(r.id))
async function run(){
  while(pending.length){
    const {id,payload}=pending.shift()
    const r=await publish(root,id,payload,{family:'data-analysis',tag:'queue-review'})
    assert.equal(r.advice,payload)
    seen.set(id,r)
    appendFileSync(ledger,JSON.stringify(r)+'\n',{flush:true})
  }
}
await Promise.all(list(4,run))
let bytes=0,records=0
const receipts=[]
for(const {id,payload,prefix,name,i,s} of jobs){
  const r=seen.get(id)
  assert.ok(r.digest&&r.recipeHash&&r.level==='H0'&&r.revision===1&&r.advice===payload)
  receipts.push([id,r.digest,r.recipeHash])
  bytes+=Buffer.byteLength(payload)
  r.advice.slice(prefix.length).split('/').forEach((part,j)=>{
    const rows=part.split('|').map(v=>{
      assert.match(v,/^\d{4}$/)
      return [+v.slice(0,2),+v.slice(2)]
    })
    assert.equal(rows.length,18)
    records+=rows.length
    got[name][i+j][s]=rows
  })
}
assert.deepEqual(got,sent)
const file=new URL('messages.gz',import.meta.url),log=new URL('exchange.json',import.meta.url)
const summary={packets:jobs.length,records,bytes,ids:hash(jobs.map(j=>j.id)),readback:hash(got)}
const raw=Buffer.from(JSON.stringify(got))
if(process.argv.includes('--freeze')){
  writeFileSync(file,gzipSync(raw),{flag:'wx'})
  writeFileSync(log,JSON.stringify({...summary,receipts:hash(receipts)},null,2)+'\n',{flag:'wx'})
}
assert.deepEqual(gunzipSync(readFileSync(file)),raw)
const {receipts:original,...expected}=JSON.parse(readFileSync(log))
assert.deepEqual(summary,expected)
console.log(summary)
