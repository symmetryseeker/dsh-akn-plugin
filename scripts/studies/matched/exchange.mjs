// Each extra packet consists of one public shard and 31 slot / class pairs.
import {readFileSync,writeFileSync,appendFileSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {publish} from '../chronicle/exchange.mjs'

const root=resolve('.work/study58')
const sha=x=>createHash('sha256').update(x).digest('hex')
const spec=JSON.parse(readFileSync(new URL('inputs.json',import.meta.url)))
const local=k=>resolve(root,k)
const raw=readFileSync(local('classes.json'))
assert.equal(sha(raw),spec.hashes['classes.json'])
const classes=JSON.parse(raw)
const seen=new Map(),jobs=[],file=local('receipts.jsonl')
if(existsSync(file))for(const s of readFileSync(file,'utf8').trim().split('\n').filter(Boolean)){
  const r=JSON.parse(s)
  seen.set(r.id,r)
}
const fmt=j=>String(j).padStart(2,'0')
for(let i=0;i<60;i++){
  const body=classes[i>>1].slice(31).map((label,j)=>fmt(j+31)+fmt(label)).join('|')
  const payload='History '+spec.hashes['train.u8']+' shard '+fmt(i)+' verified slot and class '+body
  const id=sha('aen58/'+payload)
  jobs.push({id,payload})
}
const pending=jobs.filter(t=>!seen.has(t.id))
async function worker(){
  while(pending.length){
    const {id,payload}=pending.shift()
    const r=await publish(root,id,payload,{family:'data-analysis',tag:'matched-history'})
    assert.equal(r.advice,payload)
    appendFileSync(file,JSON.stringify(r)+'\n',{flush:true})
    seen.set(id,r)
  }
}
await Promise.all(Array.from({length:4},worker))
const receipts=[]
let bytes=0
const packets=jobs.map(({id,payload},i)=>{
  const r=seen.get(id)
  assert.ok(r.id===id&&r.digest&&r.recipeHash&&r.level==='H0'&&r.revision===1&&r.advice===payload)
  bytes+=Buffer.byteLength(r.advice)
  receipts.push([r.digest,r.recipeHash])
  const [prefix,digest,field,shard,...rest]=r.advice.split(' ')
  assert.equal(prefix,'History')
  assert.equal(digest,spec.hashes['train.u8'])
  assert.equal(field,'shard')
  assert.equal(+shard,i)
  const rows=rest.at(-1).split('|').map(v=>{
    assert.match(v,/^\d{4}$/)
    return [62*(+shard)+Number(v.slice(0,2)),+v.slice(2)]
  })
  assert.deepEqual(rows,classes[i>>1].slice(31).map((y,k)=>[62*i+31+k,y]))
  return rows
})
const back=JSON.stringify(packets)
const basic={packets:packets.length,records:packets.flat().length,bytes,readback:sha(back),ids:sha(JSON.stringify(jobs.map(r=>r.id)))}
const summary=new URL('exchange.json',import.meta.url)
if(process.argv.includes('--freeze')){
  writeFileSync(summary,JSON.stringify({...basic,receipts:sha(JSON.stringify(receipts))},null,2)+'\n',{flag:'wx'})
}
const {receipts:old,...reference}=JSON.parse(readFileSync(summary))
assert.deepEqual(reference,basic)
writeFileSync(local('back.json'),back)
console.log(basic)
