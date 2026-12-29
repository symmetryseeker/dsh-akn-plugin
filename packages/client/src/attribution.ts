import { z } from 'zod'
import { canonicalJson, sha256 } from '@aen/protocol'

const margin = z.strictObject({
  total: z.int().positive(), passed: z.int().nonnegative(), missing: z.int().nonnegative(),
}).refine(m => m.passed <= m.total - m.missing, 'Inconsistent outcomes')
const values = z.strictObject({ correction: z.number().positive(), regression: z.number().positive() })
const comparison = z.strictObject({
  pull: margin, push: margin, values,
  // Cost per assignment in push minus that in pull, in common utility units.
  incrementalCost: z.number().nullable(),
})

/** Plug-in identification bounds for binary marginal rates. Neither a
 * confidence interval nor a causal estimate from observational logs. */
export function boundMarginalTransfer(input: z.input<typeof comparison>) {
  const { pull, push, values: { correction: b, regression: h }, incrementalCost } = comparison.parse(input)
  const rates = (m: z.infer<typeof margin>) => ({
    lower: m.passed / m.total, upper: (m.passed + m.missing) / m.total,
  })
  const baseline = rates(pull)
  const treatment = rates(push)
  // Joint pass probability ranges from max(0, p0+p1-1) to min(p0,p1).
  // Both payoff endpoints are increasing in p1 and decreasing in p0.
  function endpoints(p0: number, p1: number) {
    const gainMin = Math.max(0, p1 - p0)
    const lossMin = Math.max(0, p0 - p1)
    const gainMax = Math.min(p1, 1 - p0)
    const lossMax = Math.min(p0, 1 - p1)
    const aligned = b * gainMin - h * lossMin
    const opposed = b === h ? aligned : b * gainMax - h * lossMax
    return {
      gainMin, lossMin, gainMax, lossMax,
      lower: Math.min(aligned, opposed), upper: Math.max(aligned, opposed),
    }
  }
  const worst = endpoints(baseline.upper, treatment.lower)
  const best = endpoints(baseline.lower, treatment.upper)
  const gross = { lower: worst.lower, upper: best.upper }
  const net = incrementalCost === null ? null : {
    lower: gross.lower - incrementalCost, upper: gross.upper - incrementalCost,
  }
  if (net && (!Number.isFinite(net.lower) || !Number.isFinite(net.upper))) throw new Error('Utility overflow')
  return {
    baseline, treatment,
    corrected: { lower: worst.gainMin, upper: best.gainMax },
    regressed: { lower: best.lossMin, upper: worst.lossMax },
    gross, net,
  }
}

const digest = z.string().regex(/^sha256:[0-9a-f]{64}$/)
const timestamp = z.iso.datetime({ offset: true })
  .refine(t => !/\.\d{4}/.test(t) && Number.isFinite(Date.parse(t)), 'Expected millisecond precision or coarser')
const ref = z.strictObject({ revisionDigest: digest, claimId: z.string().min(1) })
const subscription = z.strictObject({
  trigger: z.enum(['task_start', 'failed_check', 'environment_change', 'new_revision']),
  status: z.enum(['control', 'cancelled', 'expired', 'local_sufficient', 'quota', 'no_match',
    'conflict', 'cooldown', 'quota_race', 'cooldown_race', 'unavailable', 'budget', 'recommended']),
  settingsDigest: digest,
  // Same order as candidates. Scoped hashes only, no underlying session or task text.
  sourceGroups: z.array(z.array(digest).min(1)),
})
const design = z.strictObject({
  scopeDigest: digest, receiverDigest: digest, stratumDigest: digest,
  policyDigest: digest, evaluatorDigest: digest, values,
  pushProbability: z.number().gt(0).lt(1),
})
const assignment = z.strictObject({
  opportunityId: z.string().min(1), capsuleDigest: digest, assignedAt: timestamp,
  arm: z.enum(['pull', 'push']), candidates: z.array(ref), selected: ref.nullable(),
  reason: z.enum(['control', 'no_match', 'withheld', 'recommended']),
  subscription: subscription.optional(),
})
export const subscriptionInput = z.strictObject({ design, arm: assignment.shape.arm, trigger: subscription.shape.trigger })
const receipt = z.strictObject({
  decisionDigest: digest, receivedAt: timestamp,
  passed: z.boolean().nullable(), cost: z.number().nonnegative().nullable(),
})
const windowInput = z.strictObject({
  design, assignments: z.array(assignment).min(1), receipts: z.array(receipt), asOf: timestamp,
})
export type RecommendationWindow = z.input<typeof windowInput>

function decisionKey(d: RecommendationWindow['design'], a: RecommendationWindow['assignments'][number]) {
  const candidates = new Set(a.candidates.map(c => canonicalJson(c)))
  if (candidates.size !== a.candidates.length) throw new Error('Duplicate candidate')
  const sub = a.subscription
  if (sub) {
    const sources = sub.sourceGroups.flat()
    if (sub.sourceGroups.length !== candidates.size || new Set(sources).size !== sources.length ||
        (sub.status === 'control') !== (a.arm === 'pull') ||
        (sub.status === 'recommended') !== (a.selected !== null) ||
        (['control', 'no_match', 'conflict', 'local_sufficient', 'quota'].includes(sub.status) && candidates.size > 0) ||
        (['cooldown', 'quota_race', 'cooldown_race'].includes(sub.status) && !candidates.size))
      throw new Error('Inconsistent subscription decision')
  }
  const empty = sub ? sub.status === 'no_match' : candidates.size === 0
  const reason = a.arm === 'pull' ? 'control' : a.selected ? 'recommended' : empty ? 'no_match' : 'withheld'
  if (a.reason !== reason || (a.selected && (a.arm === 'pull' || !candidates.has(canonicalJson(a.selected)))))
    throw new Error('Inconsistent recommendation')
  return sha256(canonicalJson({ design: d, assignment: a }))
}

/** Store this join key at assignment time. It identifies the decision, not
 * a signed proof of randomization, successful delivery or adoption. */
export function recommendationDecisionDigest(
  plan: RecommendationWindow['design'], row: RecommendationWindow['assignments'][number],
) {
  return decisionKey(design.parse(plan), assignment.parse(row))
}

/** Audit one closed roster under a common fixed randomization probability.
 * Use trusted local arrival times. At most one final receipt per assignment.
 * Missing delivery and abstention never remove a task from its assigned arm. */
export function auditRecommendationWindow(input: RecommendationWindow) {
  const { design: plan, assignments, receipts, asOf } = windowInput.parse(input)
  const cutoff = Date.parse(asOf)
  const emptyArm = () => ({ total: 0, passed: 0, missing: 0, knownCost: 0, missingCost: 0 })
  const arms = { pull: emptyArm(), push: emptyArm() }
  const decisions = { control: 0, no_match: 0, withheld: 0, recommended: 0 }
  const ids = new Set<string>()
  const roster = new Map<string, typeof assignments[number]>()
  for (const a of assignments) {
    if (ids.has(a.opportunityId) || Date.parse(a.assignedAt) > cutoff)
      throw new Error('Duplicate or future assignment')
    ids.add(a.opportunityId)
    roster.set(decisionKey(plan, a), a)
    decisions[a.reason]++
    const group = arms[a.arm]
    group.total++
    group.missing++
    group.missingCost++
  }
  const seen = new Set<string>()
  for (const r of receipts) {
    const time = Date.parse(r.receivedAt)
    if (time > cutoff) continue
    const a = roster.get(r.decisionDigest)
    if (!a || seen.has(r.decisionDigest) || time < Date.parse(a.assignedAt))
      throw new Error('Unmatched, duplicate or premature receipt')
    seen.add(r.decisionDigest)
    const group = arms[a.arm]
    if (r.passed !== null) {
      group.missing--
      if (r.passed) group.passed++
    }
    if (r.cost !== null) {
      group.missingCost--
      group.knownCost += r.cost
      if (!Number.isFinite(group.knownCost)) throw new Error('Cost overflow')
    }
  }
  const counts = ({ total, passed, missing }: ReturnType<typeof emptyArm>) => ({ total, passed, missing })
  const { pull, push } = arms
  const supported = pull.total > 0 && push.total > 0
  const incrementalCost = supported && !pull.missingCost && !push.missingCost
    ? push.knownCost / push.total - pull.knownCost / pull.total : null
  const bounds = supported ? boundMarginalTransfer({
    pull: counts(pull), push: counts(push), values: plan.values, incrementalCost,
  }) : null
  return { arms, decisions, incrementalCost, bounds }
}
