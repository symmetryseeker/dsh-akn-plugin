import { z } from 'zod'
import { canonicalJson, sha256 } from '@aen/protocol'
import type { LocalEvidenceStore } from '@aen/local-store'
import { subscriptionInput, type RecommendationWindow } from './attribution.js'
import { auditStoredRecommendation, type JournalAccess } from './journal.js'

const digest = z.string().regex(/^sha256:[0-9a-f]{64}$/)
const id = z.uuid().refine(s => s === s.toLowerCase())
const time = z.iso.datetime({ offset: true }).refine(s => !/\.\d{4}/.test(s) && Number.isFinite(Date.parse(s)))
const pair = z.strictObject({
  taskDigest: digest, capsuleDigest: digest, windowId: id, pullId: id, pushId: id,
})
const protocol = z.strictObject({
  design: subscriptionInput.shape.design,
  // Bind the actual receiver build, task environment, and fixed retrieval comparator.
  environmentDigest: digest, retrievalDigest: digest, revisionDigest: digest, claimId: z.string().min(1),
  startsAt: time, expiresAt: time,
  armCostCap: z.number().nonnegative(), minimumNet: z.number().nonnegative(),
  familySize: z.int().positive(), familyAlpha: z.number().gt(0).lt(1),
  pools: z.array(z.strictObject({
    poolDigest: digest, sharedInputs: z.array(digest), tasks: z.array(pair).min(1),
  })).min(1),
})
export type PairedRoutePlan = z.input<typeof protocol>
export interface PairedRouteReview {
  plan: PairedRoutePlan
  registeredDigest: string
  asOf: string
  /** Whole pools, in the registered order. Each window contains [pull, push]. */
  windows: { windowId: string; assignments: RecommendationWindow['assignments'] }[]
}
export interface PairedRouteAccess extends JournalAccess {
  environmentDigest: string
  retrievalDigest: string
  /** Current independent host safety assessment, never inferred from grades. */
  safety: 'clear' | 'unknown' | 'suspended'
}

/** Publish this digest with the full design before observing outcomes.
 * An input shared by multiple tasks belongs to one independent pool. */
export function pairedRouteDigest(input: PairedRoutePlan) {
  const plan = protocol.parse(input)
  const { correction, regression } = plan.design.values
  const range = correction + regression + 2 * plan.armCostCap
  if (!Number.isFinite(range) || plan.design.pushProbability !== 0.5 ||
      plan.minimumNet >= correction + plan.armCostCap || Date.parse(plan.startsAt) >= Date.parse(plan.expiresAt))
    throw new Error('Invalid paired route design')
  const ids = new Set<string>()
  const owner = new Map<string, string>()
  function unique(key: string) {
    if (ids.has(key)) throw new Error('Duplicate paired route unit')
    ids.add(key)
  }
  for (const pool of plan.pools) {
    unique(pool.poolDigest)
    for (const task of pool.tasks) {
      unique(task.taskDigest)
      unique(task.windowId)
      unique(task.pullId)
      unique(task.pushId)
    }
    for (const key of [...pool.sharedInputs, ...pool.tasks.flatMap(t => [t.capsuleDigest, t.taskDigest])]) {
      if (owner.has(key) && owner.get(key) !== pool.poolDigest)
        throw new Error('Combine dependent pools before registration')
      owner.set(key, pool.poolDigest)
    }
  }
  return sha256(canonicalJson(['aen.paired-route.v1', plan]))
}

// Invert a fixed mixture of nonnegative betting processes. Each observation
// is one equally weighted pool, normalized to [0,1]. No fitted bet sizes.
function lowerEndpoint(xs: number[], threshold: number) {
  const fractions = [1 / 32, 1 / 16, 1 / 8, 1 / 4, 1 / 2, 3 / 4]
  let lo = 0, hi = 1
  for (let i = 0; i < 52; i++) {
    const m = (lo + hi) / 2
    const logs = fractions.map(f => {
      let total = 0
      for (const x of xs) total += Math.log1p(f * (x / m - 1))
      return total
    })
    const top = Math.max(...logs)
    const mixture = top + Math.log(logs.reduce((s, x) => s + Math.exp(x - top), 0) / logs.length)
    if (mixture > threshold + 1e-12 * xs.length) lo = m
    else hi = m
  }
  return lo
}

type Bounds = { lower: number; upper: number }
function mean(xs: Bounds[]) {
  const out = { lower: 0, upper: 0 }
  for (const x of xs) {
    out.lower += x.lower / xs.length
    out.upper += x.upper / xs.length
  }
  return out
}

/** Offline review of one frozen push policy versus matched on-demand retrieval.
 * Never writes grades, changes permissions, dispatches, or pools policy versions. */
export function assessPairedRoute(store: LocalEvidenceStore, request: PairedRouteReview, access: PairedRouteAccess) {
  const { plan, registeredDigest, asOf, windows } = structuredClone(request)
  if (pairedRouteDigest(plan) !== registeredDigest) throw new Error('Paired route commitment changed')
  if (!access.readable.has(plan.revisionDigest)) throw new Error('Paired route unavailable')
  const cutoff = Date.parse(time.parse(asOf))
  const start = Date.parse(plan.startsAt)
  const end = Date.parse(plan.expiresAt)
  if (cutoff < start || !windows.length) throw new Error('Expected a nonempty paired prefix')
  const { design, armCostCap: cap } = plan
  const scores: Bounds[] = []
  const gross: Bounds[] = []
  const incrementalCost: Bounds[] = []
  const heads: string[] = []
  const counts = {
    pairs: 0, corrected: 0, regressed: 0, missingLabels: 0, missingCosts: 0,
    silent: 0, delivered: 0, unknownDelivery: 0, incompleteLookups: 0, adverse: 0,
  }
  const totals = { pull: 0, push: 0 }
  for (const pool of plan.pools) {
    if (counts.pairs === windows.length) break
    const utilities: Bounds[] = []
    const gains: Bounds[] = []
    const deltas: Bounds[] = []
    for (const task of pool.tasks) {
      const window = windows[counts.pairs]
      if (!window || window.windowId !== task.windowId || window.assignments.length !== 2)
        throw new Error('Expected the ordered prefix of whole pools')
      const [pull, push] = window.assignments
      if (!pull || !push || pull.arm !== 'pull' || push.arm !== 'push' ||
          pull.opportunityId !== task.pullId || push.opportunityId !== task.pushId ||
          !pull.subscription || !push.subscription || pull.subscription.trigger !== push.subscription.trigger ||
          window.assignments.some(a => a.capsuleDigest !== task.capsuleDigest ||
            Date.parse(a.assignedAt) < start || Date.parse(a.assignedAt) >= end) ||
          (push.selected && (push.selected.revisionDigest !== plan.revisionDigest || push.selected.claimId !== plan.claimId)))
        throw new Error('Mismatched paired intervention')
      // Always replay the exact sealed checkpoint. Never accept user-computed arm averages.
      const { head, result } = auditStoredRecommendation(store, {
        design, assignments: window.assignments, windowId: task.windowId, asOf,
      }, access)
      heads.push(head)
      const { arms, bounds } = result.evaluation
      const cost = { pull: { lower: 0, upper: cap }, push: { lower: 0, upper: cap } }
      for (const arm of ['pull', 'push'] as const) {
        const a = arms[arm], lookups = result.lookups.arms[arm]
        if (a.knownCost > cap || lookups.knownCost > cap) throw new Error('Paired route cost cap exceeded')
        if (a.missingCost) cost[arm].lower = lookups.knownCost
        else cost[arm] = { lower: a.knownCost, upper: a.knownCost }
        totals[arm] += a.knownCost
        counts.missingCosts += a.missingCost
        counts.missingLabels += a.missing
        if (lookups.meanCost === null) counts.incompleteLookups++
      }
      counts.pairs++
      if (!push.selected) counts.silent++
      counts.delivered += result.counts.delivered
      counts.unknownDelivery += result.counts.deliveryUnknown
      counts.adverse += result.review.length
      if (!arms.pull.missing && !arms.push.missing) {
        counts.corrected += bounds!.corrected.lower
        counts.regressed += bounds!.regressed.lower
      }
      // Each arm contains exactly one assignment. Gross endpoints enumerate
      // the compatible binary pair, including missing independent grades.
      const delta = { lower: cost.push.lower - cost.pull.upper, upper: cost.push.upper - cost.pull.lower }
      gains.push(bounds!.gross)
      deltas.push(delta)
      utilities.push({ lower: bounds!.gross.lower - delta.upper, upper: bounds!.gross.upper - delta.lower })
    }
    scores.push(mean(utilities))
    gross.push(mean(gains))
    incrementalCost.push(mean(deltas))
  }
  if (counts.pairs !== windows.length || ![totals.pull, totals.push].every(Number.isFinite))
    throw new Error('Unexpected paired route data')
  const low = -design.values.regression - cap, high = design.values.correction + cap
  const range = high - low
  const unit = (x: number) => Math.max(0, Math.min(1, x / range))
  const threshold = Math.log(2 * plan.familySize) - Math.log(plan.familyAlpha)
  const confidence = {
    lower: low + range * lowerEndpoint(scores.map(x => unit(x.lower - low)), threshold),
    upper: high - range * lowerEndpoint(scores.map(x => unit(high - x.upper)), threshold),
  }
  const complete = scores.length === plan.pools.length
  const stale = cutoff >= end || plan.environmentDigest !== access.environmentDigest ||
    plan.retrievalDigest !== access.retrievalDigest
  const ready = complete && !stale && access.safety === 'clear' && counts.delivered > 0 &&
    !counts.missingLabels && !counts.missingCosts && !counts.unknownDelivery && !counts.incompleteLookups
  const advice = access.safety === 'suspended' || counts.adverse ? 'pause'
    : stale ? 'revalidate'
      : confidence.upper < 0 ? 'pause'
        : ready && confidence.lower > plan.minimumNet ? 'prioritize_retest' : 'hold'
  return {
    registeredDigest, evidenceDigest: sha256(canonicalJson([registeredDigest, asOf, heads])),
    asOf, pools: scores.length, complete, stale, counts, knownCost: totals,
    gross: mean(gross), incrementalCost: mean(incrementalCost), observedNet: mean(scores), confidence, advice,
  } as const
}
