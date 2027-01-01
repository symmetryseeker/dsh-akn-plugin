// Regenerate each local queue independently of the Python outputs and score its DAG.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {prepareScheduleAudit} from '../../../dist/client.js'
import {construct} from './construct.mjs'
const load=k=>JSON.parse(readFileSync(join(process.argv[2],k+'.json')))
const shops=load('shops').slice(82),choices=load('choices'),logs=load('logs').slice(18)
const actual=load('actual')
let count=0
for(const [i,s] of load('exact').entries()){
  const audit=prepareScheduleAudit({routes:s.routes,times:s.times})
  assert.equal(shops[i].name,actual[i].task)
  for(const [key,entry] of Object.entries(choices[i].offers)){
    const source=Number(key)
    const order=construct(shops[i],source), {steps,hash}=logs[i].traces[key]
    for(const [,status,,...edits] of steps.slice(0,entry.returned)){
      if(status!=='applied') continue
      for(const [a,start,...jobs] of edits) order[a].splice(start,jobs.length,...jobs)
    }
    assert.equal(createHash('sha256').update(JSON.stringify(order)).digest('hex'),hash)
    const receipt=audit.verify({scope:audit.scope,source,attempt:0,order})
    assert.equal(receipt.makespan,actual[i].costs[key])
    count++
  }
}
console.log('Reconstructed and independently checked',count,'realized makespans')
