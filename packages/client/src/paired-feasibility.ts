import { canonicalJson, sha256 } from '@aen/protocol'
import { z } from 'zod'
import { logBetMixture, logPairedEvidence, pairedBets } from './paired-betting.js'
import { pairedRouteDigest, type PairedRoutePlan } from './paired-route.js'

const cost = z.number().nonnegative()
const planning = z.strictObject({
  pools: z.int().positive(),
  correction: z.number().positive(), regression: z.number().positive(),
  armCostCap: cost, minimumNet: cost,
  familySize: z.int().positive(), familyAlpha: z.number().gt(0).lt(1),
  // A *per-pool* bound on C_pull - C_push. A negative number means
  // every pool must pay at least this much extra, including silent pools.
  savingCeiling: z.number(),
})
export type PairedOpportunityDesign = z.input<typeof planning>

const baseline = z.strictObject({
  taskDigest: z.string().regex(/^sha256:[0-9a-f]{64}$/),
  pullPassed: z.boolean().nullable(),
  pullCost: cost.nullable(),
  exposure: z.discriminatedUnion('kind', [
    // Requires a host guarantee of identical outcomes AND a lower bound on
    // extra cost. Mere absence of a message does not certify isolation.
    z.strictObject({ kind: z.literal('invariant'), minimumExtraCost: cost }),
    z.strictObject({ kind: z.literal('eligible'), minimumPushCost: cost }),
    z.strictObject({ kind: z.literal('unknown') }),
  ]),
})
export type PairedBaseline = z.input<typeof baseline>

function scale(input: PairedOpportunityDesign) {
  const { correction, regression, armCostCap, minimumNet, familyAlpha, familySize, savingCeiling } = planning.parse(input)
  const offset = regression + armCostCap
  const range = correction + armCostCap + offset
  const m = (minimumNet + offset) / range
  if (!Number.isFinite(range) || !Number.isFinite(1 / m) || !(m > 0 && m < 1) ||
      Math.abs(savingCeiling) > armCostCap) throw new Error('Inconsistent paired planning bounds')
  const unit = (u: number) => Math.max(0, Math.min(1, (u + offset) / range))
  const logThreshold = Math.log(2 * familySize) - Math.log(familyAlpha)
  return { unit, m, logThreshold, range }
}

/** Necessary number of pools with any possible correction at the fixed
 * terminal look. No task data are required. A null count means even all
 * such pools cannot suffice. A non-null count never certifies power. */
export function pairedOpportunityFrontier(input: PairedOpportunityDesign) {
  const d = planning.parse(input)
  const { pools: n, correction, savingCeiling } = d
  const { unit, m, logThreshold } = scale(d)
  const tie = unit(savingCeiling), gain = unit(correction + savingCeiling)
  const logAt = (k: number) => logBetMixture(pairedBets.map(f =>
    k * Math.log1p(f * (gain / m - 1)) + (n - k) * Math.log1p(f * (tie / m - 1))))
  // Near equality counts as possible. Never exclude a design on a tie
  // within roundoff, including at the production inverter's tolerance.
  const possible = (k: number) => logAt(k) >= logThreshold - 1e-12 * n
  let lo = 0, hi = n
  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2)
    if (possible(mid)) hi = mid
    else lo = mid + 1
  }
  const minimumPools = possible(lo) ? lo : null
  return {
    designDigest: sha256(canonicalJson(['aen.paired-opportunity.v1', d])),
    minimumPools, logThreshold, allPossibleLogEvidence: logAt(n),
  }
}

function average(xs: number[]) {
  // Compensated sum of bounded per-observation contributions.
  let sum = 0, carry = 0
  for (const x of xs) {
    const y = x / xs.length - carry
    const next = sum + y
    carry = (next - sum) - y
    sum = next
  }
  return sum
}

/** Planning or retrospective audit only. Pass a complete ordered baseline
 * roster of pilot data, never a subset chosen after observing results.
 * This does not access an evidence store or modify a live assignment. */
export function boundPairedFeasibility(plan: PairedRoutePlan, registeredDigest: string, rows: readonly PairedBaseline[]) {
  if (pairedRouteDigest(plan) !== registeredDigest) throw new Error('Paired route commitment changed')
  const data = z.array(baseline).parse(rows)
  const { armCostCap: cap, minimumNet, familySize, familyAlpha, design: { values } } = plan
  const { unit, m, logThreshold, range } = scale({
    pools: plan.pools.length, ...values, armCostCap: cap, minimumNet, familySize, familyAlpha, savingCeiling: cap,
  })
  const counts = {
    tasks: 0, pools: plan.pools.length, pullFailures: 0, eligibleFailures: 0,
    missingLabels: 0, missingCosts: 0, unknownExposure: 0, invariant: 0, possiblePools: 0,
  }
  const restricted: number[] = [], unrestricted: number[] = []
  for (const pool of plan.pools) {
    const narrow: number[] = [], wide: number[] = []
    let possible = false
    for (const task of pool.tasks) {
      const row = data[counts.tasks++]
      if (row?.taskDigest !== task.taskDigest) throw new Error('Expected the entire ordered baseline')
      const { pullPassed, pullCost, exposure } = row
      const price = pullCost ?? cap
      const floor = exposure.kind === 'eligible' ? exposure.minimumPushCost : 0
      if (price > cap || floor > cap || (exposure.kind === 'invariant' &&
          (pullCost ?? 0) + exposure.minimumExtraCost > cap + 4 * Number.EPSILON * cap))
        throw new Error('Baseline or minimum treatment cost exceeds arm cap')
      counts.missingLabels += Number(pullPassed === null)
      counts.missingCosts += Number(pullCost === null)
      counts.pullFailures += Number(pullPassed === false)
      counts.unknownExposure += Number(exposure.kind === 'unknown')
      counts.eligibleFailures += Number(exposure.kind === 'eligible' && pullPassed === false)
      // Unknown pull outcomes may always be failures. A perfect free
      // treatment maximizes the score even if the baseline passed.
      const best = (pullPassed === true ? 0 : values.correction) + price
      wide.push(best)
      if (exposure.kind === 'invariant') {
        counts.invariant++
        narrow.push(-exposure.minimumExtraCost)
      } else {
        possible ||= pullPassed !== true
        narrow.push(best - floor)
      }
    }
    counts.possiblePools += Number(possible)
    restricted.push(average(narrow))
    unrestricted.push(average(wide))
  }
  if (counts.tasks !== data.length) throw new Error('Unexpected extra baseline rows')
  function summarize(scores: number[]) {
    const meanCeiling = average(scores)
    const logEvidenceCeiling = logPairedEvidence(scores.map(unit), m)
    return {
      meanCeiling, logEvidenceCeiling,
      meanBlocked: meanCeiling < minimumNet - 1e-12 * range,
      evidenceBlocked: logEvidenceCeiling < logThreshold - 1e-12 * scores.length,
    }
  }
  return {
    registeredDigest, inputDigest: sha256(canonicalJson(['aen.paired-feasibility.v1', registeredDigest, data])),
    counts, logThreshold, restricted: summarize(restricted), unrestricted: summarize(unrestricted),
  }
}
