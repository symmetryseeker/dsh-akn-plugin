// Only the new short lessons go into H0 drafts, never the raw questions.
import assert from 'node:assert/strict'
import { appendFileSync,existsSync } from 'node:fs'
import { root,path,hash,lines,read,json,pastRows,frozen } from './common.mjs'
const sources=pastRows()
const publish=process.argv.includes('--live')?(await import('./exchange.mjs')).publish:null
const records=lines('receipts.jsonl')
const book=new Map(records.map(r=>[r.id,r]))
assert.equal(book.size,records.length)
const groups=[]
for(let i=0;i<sources.length;i+=4){
  const set=sources.slice(i,i+4)
  assert.ok(set.every(r=>r.owner===set[0].owner&&r.ds===set[0].ds))
  const payload=set.map((r,k)=>(k+1)+'. '+(r.lesson||'No reusable lesson.')).join(' | ')
  const id=hash(set.map(r=>[r.owner,r.ds,r.id,r.guess,r.lesson]))
  groups.push({id,payload})
}
const queue=groups.filter(g=>!book.has(g.id))
async function worker(){
  while(queue.length){
    const {id,payload}=queue.shift()
    assert.ok(publish,'Missing archived receipt')
    const receipt=await publish(root,id,payload)
    appendFileSync(path('receipts.jsonl'),JSON.stringify(receipt)+'\n')
    book.set(id,receipt)
    if(book.size%16===0)console.log(book.size,'receipts')
  }
}
await Promise.all([worker(),worker(),worker()])
assert.equal(book.size,104)
const entries=groups.map(({id,payload})=>{
  const r=book.get(id)
  assert.ok(r.advice===payload&&r.level==='H0'&&r.revision===1&&r.recipeHash&&r.digest)
  return {id,digest:r.digest,recipeHash:r.recipeHash}
})
const seal={prior:'d70abc42c7c40e45a2e0d824fb5b84c334b43046',
  history:hash(read('history.json')),sources:hash(sources),entries,
  count:sources.filter(x=>x.lesson).length}
if (!publish)assert.ok(existsSync(path('seal.json')))
frozen('seal.json',seal)
console.log('Sealed',entries.length,'packets,',seal.count,'lessons',hash(seal))
