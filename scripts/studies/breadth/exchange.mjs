// A single approved local H0 record per batch. Only public training IDs and codes.
// Each record round-trips through the repository's Codex MCP server and AEN CLI.
import assert from 'node:assert/strict'
import {appendFileSync,existsSync,readFileSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {publish} from '../chronicle/exchange.mjs'
import {hash} from '../science/design.mjs'

const root=resolve('.work/study43')
const local=path=>join(root,path)
const refs=JSON.parse(readFileSync(new URL('refs.json',import.meta.url)))
const tasks=Object.keys(refs).filter(k=>!refs[k].model)
const ledger=local('receipts.jsonl')
const cards=new Map()
if(existsSync(ledger)) for(const s of readFileSync(ledger,'utf8').split(/\r?\n/).filter(Boolean)) {
  const row=JSON.parse(s)
  cards.set(row.id,row)
}
const packets=[]
let complete=true
for (const code of tasks) for (let i=0;i<4;i++) {
  const file=local(code+'/sender-'+i+'.json')
  if(!existsSync(file)) { complete=false;continue }
  for (const [r,records] of JSON.parse(readFileSync(file)).entries()) {
    for (let start=0;start<records.length;start+=48) {
      const part=records.slice(start,start+48)
      const text='Public training review. Row, forecast, verified class. '+part.map(([k,g,y])=>k+':'+g+'>'+y).join(' | ')
      const payload=text.length>640?text.replaceAll(' | ','|'):text
      const id=hash(['aen43',code,refs[code].revision,r,i,start,payload])
      packets.push({id,code,r,i,payload})
    }
  }
}
const jobs=packets.filter(x=>!cards.has(x.id))
const total=jobs.length
console.log('Available packets',packets.length,'new',total,'all sources',complete)
async function worker() {
  while(jobs.length) {
    const {id,payload}=jobs.shift()
    const result=await publish(root,id,payload,{family:'data-analysis',tag:'prototype-review'})
    assert.equal(result.advice,payload)
    appendFileSync(ledger,JSON.stringify(result)+'\n',{flush:true})
    cards.set(id,result)
    if(cards.size%24===0) console.log('Read back',cards.size)
  }
}
if(total>0) await Promise.all(Array.from({length:3},worker))
const decoded=Object.fromEntries(tasks.map(k=>[k,Array.from({length:4},()=>[])]))
const batches=[]
let bytes=0
for(const {code,r,i,id,payload} of packets) {
  const row=cards.get(id)
  assert.ok(row.level==='H0'&&row.revision===1&&row.digest&&row.recipeHash&&row.advice===payload)
  const values=Array.from(row.advice.matchAll(/(\d+):(\d+)>(\d+)/g),v=>v.slice(1).map(Number))
  assert.ok(values.length>0&&values.length<=48)
  for(const [key,g,y] of values) decoded[code][r].push([key,i,g,y])
  bytes+=Buffer.byteLength(row.advice)
  batches.push({id,digest:row.digest,recipeHash:row.recipeHash,records:values.length})
}
if(complete) {
  for(const code of tasks) {
    const {pools}=JSON.parse(readFileSync(local(code+'/visible.json')))
    for (const [r,pool] of pools.entries()) {
      const lookup=new Map(decoded[code][r].map(row=>[row[0],row]))
      assert.equal(lookup.size,pool.length)
      assert.equal(decoded[code][r].length,pool.length)
      decoded[code][r]=pool.map(([k,i])=>{
        const row=lookup.get(k)
        assert.equal(row[1],i)
        return row
      })
    }
  }
  const receipt={records:batches.reduce((n,x)=>n+x.records,0),payloadBytes:bytes,
    batches:batches.length,ids:hash(batches.map(x=>x.id)),readback:hash(decoded),seal:hash(batches)}
  writeFileSync(local('readback.json'),JSON.stringify(decoded))
  writeFileSync(local('batches.json'),JSON.stringify(batches))
  console.log(receipt)
  if(process.argv.includes('--record')) writeFileSync(new URL('exchange.json',import.meta.url),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'})
  else if(!process.argv.includes('--partial')) {
    const published=JSON.parse(readFileSync(new URL('exchange.json',import.meta.url)))
    // New local records have fresh object IDs and timestamps. Compare data and deterministic batch IDs.
    for(const k of ['readback','ids','records','payloadBytes','batches']) assert.equal(receipt[k],published[k])
  }
} else if(!process.argv.includes('--partial')) throw Error('Missing senders')
