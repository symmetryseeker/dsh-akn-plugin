// Recompute the necessary capacity with integer addition, independently
// from check.py. This needs no realized outcomes or historical decisions.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const load=file=>JSON.parse(readFileSync(new URL(file+'.json',import.meta.url)))
const rows=load('diameters')
const report=load('summary')
for(const [name,record] of Object.entries({all:report.all,...report.frequencies})){
  const bounds=rows.filter(([id])=>name==='all'||id.startsWith(name[0])).map(([,b])=>b)
  const eligible=bounds.filter(b=>b>100_000 && b<=5_000_000)
  const limit=record.necessary
  const total=eligible.reduce((a,b)=>a+BigInt(b),0n)
  const n=BigInt(bounds.length)
  assert.equal(bounds.length,record.n)
  assert.equal(eligible.length,record.review)
  assert.equal(total,BigInt(limit.totalMicros))
  assert.ok(BigInt(limit.meanCeilingMicros)*n>=total)
  assert.ok(BigInt(limit.meanCeilingMicros-1)*n<total)
  assert.equal(total<=100_000n*n,limit.excluded)
  assert.ok(limit.minCountAtCap*50>record.n && (limit.minCountAtCap-1)*50<=record.n)
}
console.log('Verified label-free capacity for the six frequencies and the overall sample')
