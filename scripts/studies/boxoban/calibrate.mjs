import assert from 'node:assert/strict'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { mock } from 'node:test'
import { clock, hash } from './material.mjs'
import { files, hex, layout, readLevels } from './levels.mjs'
import { planFor, pullOrder, registration, saved, taskCapsule } from './register.mjs'
import { denominator, runTrial } from './trial.mjs'

const mode = process.argv[2]
assert.ok(process.argv.length === 3 && ['--record','--reproduce'].includes(mode))
assert.equal(process.versions.node.split('.')[0], '24')
const file = name => new URL(name, import.meta.url)
const text = name => readFileSync(file(name),'utf8').replaceAll('\r\n','\n')
if (mode === '--record') {
  assert.ok(!existsSync(file('calibration.csv')) && !existsSync(file('calibration.json')), 'Calibration already frozen')
}
const lock = saved()
assert.deepEqual(registration(lock.index), lock)
const plan = planFor(lock.index)
const source = Object.fromEntries([
  'search.mjs','verify-path.mjs','trial.mjs','channel.mjs','material.mjs','levels.mjs','register.mjs','calibrate.mjs',
].map(name => [name, hex(text(name))]))

// No caller-selectable split, subsampling, test loader, or tuning parameters.
const valid = readLevels('valid')
const indices = valid.map((_, i) => i).filter(i => !lock.index.excluded.includes(i))
assert.equal(indices.length, 997)
assert.equal(new Set(indices.map(i => layout(valid[i]))).size, lock.index.calibrationPools)
const stats = pullOrder.map(rule => ({
  rule, solved: 0, invalid: 0, budget: 0, exhausted: 0, corrected: 0, regressed: 0,
  reads: 0, bytes: 0, expanded: 0, costUnits: 0, netUnits: 0,
}))
const runtime = Array(pullOrder.length).fill(0)
const log = '.work/boxoban59-calibration-' + process.pid + '-' + Date.now() + '.csv'
writeFileSync(log, 'level,rule,risk,expanded,read_at,bytes,outcome,steps,pushes,moves\n', { flag: 'wx' })
console.log('Calibration-only trace:', log)
let materialDigest = null
mock.timers.enable({ apis: ['Date'], now: Date.parse(clock) })
try {
  for (const [index,i] of indices.entries()) {
    let local
    const capsule = taskCapsule(1000+i) // disjoint from test IDs
    for (const [k, row] of stats.entries()) {
      const id = '00000061-0000-4000-8000-' + String(6*i+k).padStart(12,'0')
      const start = performance.now()
      const trial = runTrial(valid[i], row.rule, plan, capsule, id, 'pull')
      runtime[k] += performance.now() - start
      const { search, grade, packet, cost } = trial
      assert.equal(trial.assignment.reason, 'control')
      if (packet) {
        assert.equal(packet.request.trigger, 'agent')
        materialDigest ??= packet.content.provenance.contentDigest
        assert.equal(packet.content.provenance.contentDigest, materialDigest)
        row.reads++
        row.bytes += packet.bytes
      }
      appendFileSync(log, [i,row.rule,Number(search.risk),search.expanded,search.readAt,packet?.bytes ?? 0,
        search.outcome,grade.steps,grade.pushes,search.moves].join(',') + '\n')
      if (grade.passed !== (search.outcome === 'solved')) {
        row.invalid++
        throw new Error('Replay disagrees with search, see ' + log)
      }
      assert.ok(Object.hasOwn(row, search.outcome))
      row[search.outcome]++
      row.expanded += search.expanded
      row.costUnits += cost
      if (k === 0) local = trial
      assert.equal(search.risk, local.search.risk)
      row.corrected += Number(!local.grade.passed && grade.passed)
      row.regressed += Number(local.grade.passed && !grade.passed)
    }
    if ((index+1) % 200 === 0) console.log('Completed all six rules for', index+1, 'validation tasks')
  }
} finally {
  mock.timers.reset()
}
for (const row of stats) {
  assert.equal(row.solved + row.budget + row.exhausted, indices.length)
  row.netUnits = denominator*row.corrected - 768000*row.regressed - (row.costUnits - stats[0].costUnits)
  assert.ok(Number.isSafeInteger(row.netUnits))
}
const winner = stats.reduce((best,row) => row.netUnits > best.netUnits ? row : best)
const csv = readFileSync(log, 'utf8')
const result = {
  study: 59, phase: 'validation-only', preregistration: lock.pairedRouteDigest,
  validSHA256: files.valid, excluded: lock.index.excluded, tasks: indices.length, denominator,
  source, csvSHA256: hex(csv), materialDigest, stats, winner: winner.rule,
  selectedDigest: hash([plan.retrievalDigest, winner.rule, source, hex(csv)]),
}
if (mode === '--record') {
  writeFileSync(file('calibration.csv'), csv, { flag: 'wx' })
  writeFileSync(file('calibration.json'), JSON.stringify({
    ...result, runtime: { node: process.version, platform: process.platform, elapsedMs: runtime.map(Math.round) },
  }, null, 2) + '\n', { flag: 'wx' })
} else {
  const { runtime: originalTiming, ...frozen } = JSON.parse(text('calibration.json'))
  assert.deepEqual(result, frozen)
  assert.equal(csv, text('calibration.csv'))
}
console.table(stats)
console.log('Validation winner:', winner.rule, result.selectedDigest)
