import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { boundPairedFeasibility, pairedOpportunityFrontier, pairedRouteDigest } from '../dist/client.js'

const hash = s => 'sha256:' + createHash('sha256').update(s).digest('hex')
const uuid = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const design = { correction: 1, regression: 1.5, armCostCap: 0.015, minimumNet: 0.01, familySize: 1, familyAlpha: 0.05 }
function pilot(sizes) {
  const rows = []
  const { correction, regression, ...terms } = design
  const plan = {
    ...terms, startsAt: '2026-01-01T00:00:00Z', expiresAt: '2026-01-02T00:00:00Z',
    design: {
      scopeDigest: hash('scope'), receiverDigest: hash('receiver'), stratumDigest: hash('stratum'),
      policyDigest: hash('policy'), evaluatorDigest: hash('evaluator'), pushProbability: 0.5,
      values: { correction, regression },
    },
    environmentDigest: hash('env'), retrievalDigest: hash('pull'), revisionDigest: hash('revision'), claimId: 'a',
    pools: sizes.map((length, j) => ({
      poolDigest: hash('pool' + j), sharedInputs: [hash('start' + j)],
      tasks: Array.from({ length }, () => {
        const i = rows.length, taskDigest = hash('task' + i)
        rows.push({ taskDigest, pullPassed: true, pullCost: 0.005, exposure: { kind: 'unknown' } })
        return { taskDigest, capsuleDigest: hash('intent' + i),
          windowId: uuid(3*i), pullId: uuid(3*i+1), pushId: uuid(3*i+2) }
      }),
    })),
  }
  const digest = pairedRouteDigest(plan)
  return { rows, plan, run: (r = rows) => boundPairedFeasibility(plan, digest, r) }
}
const near = (a,b) => assert.ok(Math.abs(a-b) < 1e-11, a + ' vs ' + b)
const fractions = [1/32,1/16,1/8,1/4,1/2,3/4]
function evidence(values) {
  return fractions.reduce((s, f) => s + values.reduce((p, u) => p * (1 + f*(u-0.01)/1.525), 1), 0)/6
}

test('feasibility binds every pilot row and rejects treatment labels, cost violations and broken rosters', () => {
  const { plan, rows, run } = pilot([2,1])
  const d = run().inputDigest
  assert.throws(() => run(rows.slice(1)))
  assert.throws(() => run(rows.toReversed()))
  assert.throws(() => run([...rows, rows[0]]))
  assert.throws(() => run([rows[0],rows[0],rows[2]]))
  for (const change of [
    { pushPassed: true }, { pullCost: -0.01 }, { pullCost: 0.016 }, { pullCost: NaN },
    { exposure: { kind: 'invariant', minimumExtraCost: 0.011 } },
    { exposure: { kind: 'eligible', minimumPushCost: 0.016 } },
    { exposure: { kind: 'unknown', minimumPushCost: 0.01 } },
  ]) assert.throws(() => run([{ ...rows[0], ...change }, ...rows.slice(1)]))
  rows[1].pullPassed = false
  assert.notEqual(run().inputDigest, d)
  plan.familySize = 2
  assert.throws(() => run(), /commitment/)
})

test('unequal pools, proven isolation and missing evidence have distinct bounds', () => {
  const { rows, run } = pilot([1,3])
  rows[0].pullPassed = false
  rows[0].exposure = { kind: 'invariant', minimumExtraCost: 0.001 }
  rows[1].pullPassed = false
  rows[1].exposure = { kind: 'eligible', minimumPushCost: 0.003 }
  rows[2].pullPassed = null
  rows[2].pullCost = null
  const result = run()
  const ceilings = [-0.001, (1.002+1.015+0.005)/3]
  near(result.restricted.meanCeiling, (ceilings[0]+ceilings[1])/2)
  near(result.restricted.logEvidenceCeiling, Math.log(evidence(ceilings)))
  near(result.unrestricted.meanCeiling, (1.005+(1.005+1.015+0.005)/3)/2)
  assert.deepEqual(result.counts, {
    tasks: 4, pools: 2, pullFailures: 2, eligibleFailures: 1,
    missingLabels: 1, missingCosts: 1, unknownExposure: 2, invariant: 1, possiblePools: 1,
  })
  rows[2].pullPassed = true
  rows[2].pullCost = 0
  assert.ok(run().restricted.meanCeiling < result.restricted.meanCeiling)
  rows[0].exposure = { kind: 'unknown' }
  assert.equal(run().counts.possiblePools, 2)
})

test('upper envelopes dominate every binary outcome and both cost endpoints on a small roster', () => {
  const { rows, run } = pilot([1,2])
  rows[0].exposure = { kind: 'invariant', minimumExtraCost: 0.001 }
  rows[1].exposure = { kind: 'eligible', minimumPushCost: 0.004 }
  for (let a = 0; a < 8; a++) {
    rows.forEach((r,i) => { r.pullPassed = !!(a & (1 << i)) })
    const { restricted, unrestricted } = run()
    assert.ok(restricted.meanCeiling <= unrestricted.meanCeiling)
    assert.ok(restricted.logEvidenceCeiling <= unrestricted.logEvidenceCeiling)
    let best = -Infinity
    for (let b = 0; b < 8; b++) for (let c = 0; c < 8; c++) {
      if ((a & 1) !== (b & 1)) continue
      const scores = rows.map((r,i) => {
        const pass = !!(b & (1 << i))
        const price = (c & (1 << i)) ? 0.015 : [0.006,0.004,0][i]
        return (pass === r.pullPassed ? 0 : pass ? 1 : -1.5) + r.pullCost - price
      })
      const pools = [scores[0], (scores[1]+scores[2])/2]
      assert.ok((pools[0]+pools[1])/2 <= restricted.meanCeiling + 1e-12)
      best = Math.max(best, Math.log(evidence(pools)))
    }
    near(restricted.logEvidenceCeiling, best)
  }
})

test('necessary opportunity counts agree with exhaustive direct products across planning assumptions', () => {
  for (const familySize of [1,3]) for (const savingCeiling of [-0.015,-0.001,0,0.015]) {
    for (let n = 1; n <= 48; n++) {
      let k = null
      for (let i = 0; i <= n; i++) {
        const e = evidence(Array.from({ length: n }, (_,j) => savingCeiling + Number(j < i)))
        if (e > 40*familySize) { k = i; break }
      }
      const result = pairedOpportunityFrontier({ ...design, pools: n, savingCeiling, familySize })
      assert.equal(result.minimumPools, k)
      near(result.logThreshold, Math.log(40*familySize))
    }
  }
  const inputs = { ...design, pools: 998, savingCeiling: -0.001 }
  assert.equal(pairedOpportunityFrontier(inputs).minimumPools, 27)
  assert.equal(pairedOpportunityFrontier({ ...inputs, pools: 4000, savingCeiling: 0.015 }).minimumPools, 0)
  for (const invalid of [{ savingCeiling: 0.016 }, { savingCeiling: -0.016 }, { pools: 0 },
    { minimumNet: 1.015 }, { familySize: 0 }, { familyAlpha: 1 }, { correction: Infinity }])
    assert.throws(() => pairedOpportunityFrontier({ ...inputs, ...invalid }))
})
