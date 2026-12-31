import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {CertifiedWeightedReview, CertifiedReviewWaves} from '../../../dist/client.js'

const file = name => new URL(name,import.meta.url)
const text = name => readFileSync(file(name),'utf8').replaceAll('\r\n','\n')
const sha = s => createHash('sha256').update(s).digest('hex')
const id = value => 'sha256:'+sha(JSON.stringify(value))
const lock = JSON.parse(text('inputs.json'))
for (const [name, expected] of Object.entries(lock.files)) assert.equal(sha(text(name)), expected)
assert.deepEqual(Object.values(lock.groups).map(x=>x.sizes.reduce((a,b)=>a+b,0)),[875,392])
if (process.argv[2]==='--verify') {
  console.log('Verified frozen files and registered group sizes.')
  process.exit(0)
}

const panels = JSON.parse(text('panels.json'))
for (const name of ['train','test']) assert.deepEqual(panels[name].map(g=>g.length),lock.groups[name].sizes)
const bit = (mask,i) => (mask>>i)&1
const stats = lock.names.map(()=>[[1,1],[1,1]])
for (const [votes,mask,gold] of panels.train.flat()) {
  stats.forEach((bands,i) => bands[bit(mask,i)][Number(bit(votes,i)===gold)]++)
}
const roster = stats.map((bands,i) => ({
  origin:id(lock.names[i]),
  weights:bands.map(([bad,good])=>Math.round(1e6*Math.max(0,Math.log(good/bad)))),
}))

// Simulate an approved roster. The planner never sees raw vote IDs or hidden tiers.
// Requests for a wave are fixed before any of its replies are generated.
function evaluate(plan,votes,mask,parallel) {
  const {scope,receiver} = plan
  const run = parallel ? new CertifiedReviewWaves(plan) : new CertifiedWeightedReview(plan)
  const known = new Map([[receiver,bit(votes,receiver)]])
  const waves = []
  let s = run.step(scope)
  while (s.kind === 'read') {
    const ids = parallel ? s.slots : [s.slot]
    assert.ok(ids.length>0)
    waves.push(ids.join(''))
    const replies = ids.map(slot => {
      assert.ok(!known.has(slot))
      const v = bit(votes,slot)
      const sameAs = [...known].find(([,q])=>q===v)?.[0] ?? null
      known.set(slot,v)
      return {slot,scope,tier:bit(mask,slot),sameAs}
    })
    s = run.step(scope,parallel ? replies : replies[0])
  }
  assert.equal(s.kind,'decided')
  assert.ok(known.has(s.reference))
  return {ballot:known.get(s.reference), waves}
}

const rows = ['group,index,receiver,audit,serial,waves,decision']
let t = 0
for (const [group,stream] of panels.test.entries()) {
  for (const [votes,mask] of stream) {
    for (let i=0;i<5;i++) {
      const plan = {scope:id([lock.groups.test.order,t,i,roster]),receiver:i,options:2,
        roster,margin:405465,limit:4,fullAudit:t%4===0,localTier:bit(mask,i),order:'max_weight'}
      const serial = evaluate(plan,votes,mask,false)
      const batched = evaluate(plan,votes,mask,true)
      const path = serial.waves.join('')
      assert.equal(path,batched.waves.join(''))
      if (plan.fullAudit) assert.deepEqual(batched.waves,[path])
      const totals = [0,0]
      roster.forEach((p,j) => { totals[bit(votes,j)] += p.weights[bit(mask,j)] })
      const own = bit(votes,i)
      const full = totals[1-own] > totals[own]+plan.margin ? 1-own : own
      assert.equal(serial.ballot,full)
      assert.equal(batched.ballot,full)
      rows.push([group,t,i,Number(plan.fullAudit),path,batched.waves.join('|'),full].join(','))
    }
    t++
  }
}
assert.equal(t,875)
const csv = rows.join('\n')+'\n'
if (process.argv[2]==='--write') writeFileSync(file('traces.csv'),csv,{flag:'wx'})
else {
  assert.equal(process.argv[2],'--check')
  assert.equal(text('traces.csv'),csv)
}
console.log('Verified identical binary choices, serial slots and ordered batches at 4,375 receiver positions.')
