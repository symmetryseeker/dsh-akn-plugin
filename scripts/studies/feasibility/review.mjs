import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { boundPairedFeasibility, pairedOpportunityFrontier } from '../../../dist/client.js'
import { planFor, saved } from '../boxoban/register.mjs'
import { files, hex } from '../boxoban/levels.mjs'
import { hash } from '../boxoban/material.mjs'

// Replay a published comparison as a regression fixture. Only P, the
// trigger and the cost schedule enter the bounds. No board or X outcome.
const lock = saved(), plan = planFor(lock.index)
const csv = readFileSync(new URL('../boxoban/heldout.csv', import.meta.url), 'utf8').replaceAll('\r\n','\n')
assert.equal(hex(csv), 'c46b87433f1e4c106cb01eff018724d8b90ddc245061cb36d6d71fee084fa988')
const rows = []
for (const line of csv.trimEnd().split('\n').slice(1)) {
  const [,id,arm,risk,,,,,cost,outcome] = line.split(',')
  if (arm !== 'P') continue
  assert.ok(['0','1'].includes(risk) && ['solved','budget','exhausted'].includes(outcome))
  rows.push({
    taskDigest: hash([files.test, Number(id)]),
    pullPassed: outcome === 'solved', pullCost: Number(cost)/512000,
    exposure: risk === '1' ? { kind: 'eligible', minimumPushCost: 0.005 }
      : { kind: 'invariant', minimumExtraCost: 0.001 },
  })
}
const historical = boundPairedFeasibility(plan, lock.pairedRouteDigest, rows)
assert.equal(historical.counts.tasks, 1000)
assert.equal(historical.counts.possiblePools, 8)
assert.ok(historical.restricted.meanBlocked && historical.restricted.evidenceBlocked)
assert.ok(!historical.unrestricted.meanBlocked && historical.unrestricted.evidenceBlocked)

// This grid is purely hypothetical, never a continuation of the 998 pools.
const scenarios = []
for (const pools of [499,998,2000,4000]) {
  for (const savingCeiling of [-0.001,0,0.005,0.015]) {
    const inputs = { ...lock.design, pools, savingCeiling }
    scenarios.push({ inputs, ...pairedOpportunityFrontier(inputs) })
  }
}
const output = { phase: 'historical-audit-and-design-only', historical, scenarios }
const rounded = JSON.stringify(output, (_, x) =>
  typeof x === 'number' && !Number.isInteger(x) ? Number(x.toPrecision(12)) : x, 2) + '\n'
const archive = new URL('review.json', import.meta.url)
assert.equal(process.argv.length, 3)
if (process.argv[2] === '--record') writeFileSync(archive, rounded, { flag: 'wx' })
else {
  assert.equal(process.argv[2], '--check')
  assert.equal(rounded, readFileSync(archive, 'utf8').replaceAll('\r\n','\n'))
}
console.log('Historical ceiling per thousand:', historical.restricted.meanCeiling*1000,
  'free upper e-value:', Math.exp(historical.unrestricted.logEvidenceCeiling))
console.log('Design grid:', scenarios.length, 'scenarios')
