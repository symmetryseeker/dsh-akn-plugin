// Verify the eight pre-score separation limits using only published difference counts.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { assessBatchSeparation } from '../../../packages/evaluation/src/batch-separation.ts'

const read = name => readFileSync(new URL(name,import.meta.url),'utf8')
const {diagnostics} = JSON.parse(read('lock.json'))
const [header,...data] = read('batches.csv').trim().split(/\r?\n/).map(s=>s.split(','))
assert.equal(data.length,800)
const spec = {batchSize:40,marginBps:25,criticalMicros:{lower:2544161,upper:2544162}}
for(const state of ['baseline','epoch01']){
  const rows = data.filter(r=>r[0]===state)
  assert.equal(rows.length,400)
  for(const [arm,key] of Object.entries({R:'limited',U:'majority',F:'fixed',K:'pooled'})){
    const col = header.indexOf(arm+'Diff')
    assert.ok(col>=0)
    const capacities = Array.from({length:100},(_,i)=>{
      const group = rows.slice(i*4,i*4+4)
      assert.ok(group.every(r=>Number(r[1])===i))
      return {id:String(i), possibleGains:group.reduce((a,r)=>a+Number(r[col]),0)}
    })
    const {status,gainCap,activeBatches,firstAboveUpper} = assessBatchSeparation({
      ...spec,capacities,roster:capacities.map(x=>x.id)
    })
    assert.deepEqual({status,gainCap,activeBatches,firstAboveUpper},diagnostics[state][key])
  }
}
console.log('All eight label-free limits match the public lock.')
