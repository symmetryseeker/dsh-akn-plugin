import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { PairedProbeAllocation } from '../../../dist/client.js'

const path = name => new URL(name, import.meta.url)
const text = name => readFileSync(path(name), 'utf8').replaceAll('\r\n', '\n')
const sha = s => createHash('sha256').update(s).digest('hex')
const lock = JSON.parse(text('inputs.json'))
for (const [name, expected] of Object.entries(lock.files)) assert.equal(sha(text(name)), expected)
const sizes = lock.roster.sizes
assert.equal(sizes.length, 65)
assert.equal(new Set(JSON.parse(text('schedules.json'))).size, 65)
if (process.argv[2] === '--verify') {
  console.log('Verified the locked study sources, client pool sizes and schedules.')
  process.exit(0)
}
const rows = text('ledger.jsonl').trimEnd().split('\n').map(row => JSON.parse(row))
assert.equal(rows.length, 130)
const value = [0, 1000, -1500, 0]
const change = ['neutral', 'corrected', 'regressed', 'neutral']
const header = ['pool','n','local_ok','fixed_gain','fixed_loss','adaptive_gain','adaptive_loss',
  'updates','switches','better','worse','fixed_net','adaptive_net','ceiling','targets_sha256']
const output = [header.join(',')]
let totalCal = 0
for (const [pool, pair] of sizes.entries()) {
  const sum = Object.fromEntries(header.slice(1,-1).map(k => [k,0]))
  let targets = ''
  for (const side of [0,1]) {
    const row = rows[2 * pool + side]
    assert.equal(row.pool, pool)
    assert.equal(row.side, side)
    assert.equal(row.stream.length, 2 * pair[side])
    assert.match(row.stream, /^([0-9a-f][0-3]){4}(([0-9a-f][0-3]){4})*$/)
    const prior = row.prior.map(([n,corrected,regressed]) => ({n,corrected,regressed}))
    totalCal += prior.reduce((a, r) => a + r.n, 0)
    const edge = 'sha256:' + sha(JSON.stringify(['probes61', lock.roster.fit, pool, side]))
    const policy = new PairedProbeAllocation(edge, prior)
    const due = []
    targets += '|'
    for (let batch = 0; batch < pair[side]/4; batch++) {
      const start = 8 * batch
      const cells = [0,1,2,3].map(i => parseInt(row.stream[start + 2*i], 16))
      const receipt = batch < 2 ? null : due.shift()
      const {probe,fixed,adaptive} = policy.allocate({edge,batch,cells,receipt})
      assert.equal(probe, 0)
      targets += String(fixed) + String(adaptive)
      // Read this batch's correctness bits only after both choices.
      const codes = [0,1,2,3].map(i => Number(row.stream[start + 2*i+1]))
      due.push({edge,batch,slot:probe,change:change[codes[probe]]})
      sum.n += 4
      sum.updates += Number(receipt !== null)
      sum.local_ok += codes.filter(code => code >= 2).length
      for (const [arm, slot] of [['fixed',fixed],['adaptive',adaptive]]) {
        for (const id of [probe,slot]) {
          sum[arm+'_gain'] += Number(codes[id] === 1)
          sum[arm+'_loss'] += Number(codes[id] === 2)
          sum[arm+'_net'] += value[codes[id]] - 1
        }
      }
      sum.adaptive_net -= Number(receipt !== null)
      const delta = value[codes[adaptive]] - value[codes[fixed]]
      sum.switches += Number(fixed !== adaptive)
      sum.better += Number(delta > 0)
      sum.worse += Number(delta < 0)
      sum.ceiling += Math.max(...codes.slice(1).map(c => value[c])) - value[codes[fixed]]
    }
  }
  output.push([pool, ...header.slice(1,-1).map(k => sum[k]), sha(targets)].join(','))
}
assert.equal(totalCal, lock.roster.counts.cal_queries)
const csv = output.join('\n') + '\n'
if (process.argv[2] === '--write') writeFileSync(path('pools.csv'), csv, {flag:'wx'})
else {
  assert.equal(process.argv[2], '--check')
  assert.equal(csv, text('pools.csv'))
}
console.log('Replayed all paired probe allocations on 65 fixed pools.')
