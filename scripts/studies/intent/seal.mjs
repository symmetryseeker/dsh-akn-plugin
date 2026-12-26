import {appendFileSync,existsSync} from 'node:fs'
import assert from 'node:assert/strict'
import {root,path,lines,previous,frozen,hash} from './design.mjs'
import {packets,unpack} from './packets.mjs'
const publish=process.argv.includes('--live')?(await import('../chronicle/exchange.mjs')).publish:null
const past=previous()
const receipts=lines('receipts.jsonl')
const chunks=packets(past)
const queue=chunks.filter(c=>!receipts.some(r=>r.id===c.id))
async function worker(){
  while(queue.length){
    const {id,payload}=queue.shift()
    assert.ok(publish,'Missing receipt')
    const receipt=await publish(root,id,payload,{family:'data-analysis',tag:'intent-review'})
    appendFileSync(path('receipts.jsonl'),JSON.stringify(receipt)+'\n')
    receipts.push(receipt)
  }
}
await Promise.all([worker(),worker(),worker()])
assert.deepEqual(unpack(past,receipts),past)
if(!publish)assert.ok(existsSync(path('seal.json')))
const seal=chunks.map(c=>receipts.find(r=>r.id===c.id))
frozen('seal.json',seal)
console.log('Sealed',seal.length,'packets',hash(seal))
