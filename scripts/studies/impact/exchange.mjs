// Four consecutive blocks from the same sender per envelope; decoded before evaluation.
import {readFileSync,writeFileSync,appendFileSync,existsSync} from 'node:fs'
import {resolve,join} from 'node:path'
import assert from 'node:assert/strict'
import {publish} from '../chronicle/exchange.mjs'
import {hash} from '../science/design.mjs'
const root=resolve('.work/study56')
const local=k=>join(root,k)
const spec=JSON.parse(readFileSync(new URL('inputs.json',import.meta.url)))
const proposals=JSON.parse(readFileSync(local('senders.json')))
const ledger=local('receipts.jsonl'),seen=new Map(),jobs=[]
if(existsSync(ledger)) for(const line of readFileSync(ledger,'utf8').split(/\r?\n/).filter(Boolean)){
  const row=JSON.parse(line)
  seen.set(row.id,row)
}
const fmt=x=>String(x).padStart(2,'0')
for(const [name,meta] of Object.entries(spec.meta)) {
  for(let s=0;s<3;s++) for(let i=0;i<spec.pools;i+=4) {
    const prefix='Training '+name+' sender '+s+' pools '+fmt(i)+'-'+fmt(i+3)+'. Slots 0-17 guess and review. '
    const body=proposals[name].slice(i,i+4).map(group=>group[s].map(([g,y])=>fmt(g)+fmt(y)).join('|')).join('/')
    const payload=prefix+body
    assert.ok(payload.length<=640)
    const id=hash(['aen56',meta.features,meta.labels,payload])
    jobs.push({id,name,s,i,prefix,payload})
  }
}
const pending=jobs.filter(j=>!seen.has(j.id))
async function worker(){
  while(pending.length){
    const {id,payload}=pending.shift()
    const r=await publish(root,id,payload,{family:'data-analysis',tag:'impact-review'})
    assert.equal(r.advice,payload)
    appendFileSync(ledger,JSON.stringify(r)+'\n',{flush:true})
    seen.set(id,r)
  }
}
await Promise.all(Array.from({length:4},worker))
const back=Object.fromEntries(Object.keys(spec.meta).map(k=>[k,Array.from({length:spec.pools},()=>[[],[],[]])]))
const entries=[]
let bytes=0,records=0
for(const {id,name,s,i,prefix,payload} of jobs){
  const r=seen.get(id)
  assert.ok(r.digest && r.recipeHash && r.level==='H0' && r.revision===1 && r.advice===payload)
  const pools=r.advice.slice(prefix.length).split('/')
  assert.equal(pools.length,4)
  pools.forEach((part,j)=>{
    const rows=part.split('|').map(token=>{
      assert.match(token,/^\d{4}$/)
      return [Number(token.slice(0,2)),Number(token.slice(2))]
    })
    assert.equal(rows.length,18)
    back[name][i+j][s]=rows
    records+=rows.length
  })
  bytes+=Buffer.byteLength(payload)
  entries.push([id,r.digest,r.recipeHash])
}
assert.deepEqual(back,proposals)
const summary={packets:jobs.length,bytes,records,readback:hash(back),ids:hash(jobs.map(r=>r.id)),receipts:hash(entries)}
const output=new URL('exchange.json',import.meta.url)
if(process.argv.includes('--record')) writeFileSync(output,JSON.stringify(summary,null,2)+'\n',{flag:'wx'})
else {
  const old=JSON.parse(readFileSync(output))
  for(const k of ['packets','bytes','records','readback','ids']) assert.equal(old[k],summary[k])
}
writeFileSync(local('back.json'),JSON.stringify(back))
console.log(summary)
