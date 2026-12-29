import assert from 'node:assert/strict'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { mock } from 'node:test'
import { clock, hash } from './material.mjs'
import { files, hex, inventory, readLevels } from './levels.mjs'
import { planFor, registration, saved, taskCapsule } from './register.mjs'
import { costUnits, denominator, runTrial } from './trial.mjs'
import { solve } from './search.mjs'
import { replay } from './verify-path.mjs'
import { ledger } from './checkpoint.mjs'

const mode = process.argv[2]
assert.ok(process.argv.length === 3 && ['--record','--reproduce'].includes(mode))
assert.equal(process.versions.node.split('.')[0], '24')
const file = name => new URL(name, import.meta.url)
const text = name => readFileSync(file(name),'utf8').replaceAll('\r\n','\n')
if (mode === '--record') {
  assert.ok(!existsSync(file('heldout.csv')) && !existsSync(file('heldout.json')), 'Results already sealed')
}
const lock = saved()
const selection = JSON.parse(text('calibration.json'))
const plan = planFor(lock.index)
assert.equal(selection.phase, 'validation-only')
assert.equal(lock.pairedRouteDigest, selection.preregistration)
assert.equal(lock.pairedRouteDigest, 'sha256:36ebdfeaf6c15920507d2c1a871f81d1d8075b5f7ef1a9c9e20d67572cda0849')
assert.equal(selection.winner, 'stall-128')
assert.equal(selection.selectedDigest, 'sha256:254a1de4922a122a38d5a4b877ac21a5d5cc5c4a6d1104cdd3f4a6745f841788')
assert.equal(selection.selectedDigest, hash([plan.retrievalDigest, selection.winner, selection.source, selection.csvSHA256]))
assert.equal(hex(text('calibration.csv')), selection.csvSHA256)
for (const [name, digest] of Object.entries(selection.source)) assert.equal(hex(text(name)), digest)
const levels = readLevels('test')
assert.deepEqual(registration(inventory(readLevels('valid'), levels)), lock)
const index = new Map(levels.map((_, i) => [hash([files.test,i]), i]))
const source = Object.fromEntries(['checkpoint.mjs','heldout.mjs'].map(name => [name, hex(text(name))]))

// No directory or subscription in L or D. For D charge the same activation
// cost as X, but no subscription fee or transferred bytes.
function standalone(rows, direct) {
  const search = solve(rows, direct ? selection.winner : 'never', {
    start: risk => direct && risk, read: () => { assert.ok(direct); return plan.claimId },
  })
  const grade = replay(rows, search.moves)
  return { search, grade, packet: null, cost: costUnits(search.expanded, search.readAt !== null, false) }
}

const arms = ['L','P','X','D']
const stats = Object.fromEntries(arms.map(k => [k, {
  solved: 0, budget: 0, exhausted: 0, invalid: 0, activations: 0, reads: 0, lookups: 0,
  bytes: 0, expanded: 0, costUnits: 0, correctedVsL: 0, regressedVsL: 0,
}]))
const timing = { L: 0, P: 0, X: 0, D: 0, ledger: 0 }
function timed(arm, run) {
  const start = performance.now()
  const result = run()
  timing[arm] += performance.now() - start
  return result
}
const log = '.work/boxoban59-test-' + process.pid + '-' + Date.now() + '.csv'
writeFileSync(log, 'pool,level,arm,risk,expanded,read_at,channel,bytes,cost_units,outcome,steps,pushes,moves,decision,checkpoint\n',
  { flag: 'wx' })
console.log('Ordered test record:', log)
const pairs = []
const book = ledger(plan, lock.pairedRouteDigest, selection.materialDigest)
mock.timers.enable({ apis: ['Date'], now: Date.parse(clock) })
let report
try {
  for (const [pool, group] of plan.pools.entries()) {
    const scores = []
    for (const task of group.tasks) {
      const i = index.get(task.taskDigest)
      const rows = levels[i], capsule = taskCapsule(i)
      assert.equal(capsule.digest, task.capsuleDigest)
      const L = timed('L', () => standalone(rows, false))
      const P = timed('P', () => runTrial(rows, selection.winner, plan, capsule, task.pullId, 'pull'))
      const X = timed('X', () => runTrial(rows, selection.winner, plan, capsule, task.pushId, 'push'))
      const D = timed('D', () => standalone(rows, true))
      const start = performance.now()
      const checkpoint = await book.seal(task, capsule, P, X)
      timing.ledger += performance.now() - start
      for (const [arm, trial] of Object.entries({ L, P, X, D })) {
        const { search: s, grade: g, cost, packet, decisionDigest } = trial
        const channel = packet ? (packet.request ? 'lookup' : 'offer') : s.readAt !== null ? 'direct' : 'none'
        const a = stats[arm]
        appendFileSync(log, [pool,i,arm,Number(s.risk),s.expanded,s.readAt,channel,packet?.bytes ?? 0,
          cost,s.outcome,g.steps,g.pushes,s.moves,decisionDigest,arm === 'X' ? checkpoint : null].join(',') + '\n')
        assert.equal(s.risk, L.search.risk)
        assert.ok(cost <= denominator * plan.armCostCap)
        if (s.outcome === 'solved' && !g.passed) a.invalid++
        if (g.passed) a.solved++
        else if (s.outcome !== 'solved') {
          assert.ok(['budget','exhausted'].includes(s.outcome))
          a[s.outcome]++
        }
        a.activations += Number(s.readAt !== null)
        a.reads += Number(!!packet)
        a.lookups += Number(!!packet?.request)
        a.bytes += packet?.bytes ?? 0
        a.expanded += s.expanded
        a.costUnits += cost
        a.correctedVsL += Number(!L.grade.passed && g.passed)
        a.regressedVsL += Number(L.grade.passed && !g.passed)
      }
      assert.deepEqual(X.search, D.search, 'Direct rule divergence. Stop interpretation.')
      assert.deepEqual(X.grade, D.grade)
      if (!X.search.risk) assert.deepEqual(X.search, P.search)
      const gross = Number(!P.grade.passed && X.grade.passed) - 1.5 * Number(P.grade.passed && !X.grade.passed)
      scores.push({ level: i, netUnits: denominator * gross - (X.cost - P.cost),
        shifted: X.search.readAt !== P.search.readAt, atRisk: X.search.risk, pullFailed: !P.grade.passed })
    }
    pairs.push({ pool, scores, netUnits: scores.reduce((sum,x) => sum + x.netUnits, 0) / scores.length })
    if ((pool+1) % 200 === 0) console.log('Sealed pools:', pool+1)
  }
  // No interim analysis, adaptive stopping or partial evaluation.
  report = timed('ledger', () => book.finish())
} finally {
  mock.timers.reset()
  book.close()
}
const all = pairs.flatMap(x => x.scores)
assert.equal(new Set(all.map(x => x.level)).size, 1000)
assert.equal(report.counts.pairs, 1000)
assert.equal(report.pools, 998)
assert.equal(report.counts.delivered, stats.X.reads - stats.X.lookups)
for (const group of Object.values(stats)) {
  assert.equal(group.solved + group.budget + group.exhausted + group.invalid, 1000)
  assert.equal(group.invalid, 0, 'Invalid solution. Stop interpretation.')
}
const units = pairs.reduce((sum, x) => sum + x.netUnits, 0)
assert.ok(Math.abs(units / (denominator * pairs.length) - report.observedNet.lower) < 1e-12)
const min = Math.min(...pairs.map(x => x.netUnits))
const worst = pairs.filter(x => x.netUnits === min).map(x => ({
  pool: x.pool, levels: x.scores.map(s => s.level), netUnits: min,
}))
const csv = readFileSync(log, 'utf8')
const result = {
  study: 59, phase: 'held-out', release: lock.release, testSHA256: files.test,
  calibration: selection.selectedDigest, winner: selection.winner, source, csvSHA256: hex(csv), denominator,
  stats, sameDirect: all.length, changedTiming: all.filter(x => x.shifted).length,
  exposedPullFailures: all.filter(x => x.atRisk && x.pullFailed).length,
  worst, report, statisticalGate: report.confidence.lower > plan.minimumNet,
  independentHostSafety: 'unknown',
}
if (mode === '--record') {
  const elapsedMs = Object.fromEntries(Object.entries(timing).map(([k,v]) => [k,Math.round(v)]))
  writeFileSync(file('heldout.csv'), csv, { flag: 'wx' })
  writeFileSync(file('heldout.json'), JSON.stringify({
    ...result, runtime: { node: process.version, platform: process.platform, elapsedMs },
  }, null, 2) + '\n', { flag: 'wx' })
} else {
  const { runtime, ...original } = JSON.parse(text('heldout.json'))
  assert.deepEqual(result, original)
  assert.equal(csv, text('heldout.csv'))
}
console.log('Complete', report.counts, report.observedNet, report.confidence, report.advice)
