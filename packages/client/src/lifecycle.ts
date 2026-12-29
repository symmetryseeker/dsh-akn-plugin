import { z } from 'zod'
import {
  canonicalJson, finalizeProtocolObject, sha256, validateProtocolObject,
  type ContextInjectionObservation, type ExperienceContextPlan, type FeedbackEvent,
} from '@aen/protocol'
import { checkedLocalMeasurement, validRollback } from '@aen/local-store'
import {
  auditRecommendationWindow, recommendationDecisionDigest, type RecommendationWindow,
} from './attribution.js'

type Assignment = RecommendationWindow['assignments'][number]
const purpose = 'https://aen.dev/extensions/aen/context-purpose'
const time = z.iso.datetime({ offset: true })
  .refine(t => !/\.\d{4}/.test(t) && Number.isFinite(Date.parse(t)))
const envelope = { decisionDigest: z.string().regex(/^sha256:[0-9a-f]{64}$/), receivedAt: time }
// Check the envelope here. The plan, observation and measurement handlers
// perform full AEXP validation including the digest before using each body.
function tagged<T extends { objectType: string }>(kind: T['objectType']) {
  return z.custom<T>(v => !!v && typeof v === 'object' && 'objectType' in v && v.objectType === kind)
}
const eventSchema = z.discriminatedUnion('kind', [
  z.strictObject({ ...envelope, kind: z.literal('undelivered') }),
  z.strictObject({ ...envelope, kind: z.literal('delivered'), plan: tagged<ExperienceContextPlan>('experience_context_plan') }),
  z.strictObject({ ...envelope, kind: z.literal('opened') }),
  z.strictObject({
    ...envelope, kind: z.literal('injection'),
    observation: tagged<ContextInjectionObservation>('context_injection_observation'),
  }),
  z.strictObject({ ...envelope, kind: z.literal('feedback'), feedback: tagged<FeedbackEvent>('feedback') }),
])
export type RecommendationEvent = z.input<typeof eventSchema>

const runId = z.uuid().refine(id => id === id.toLowerCase(), 'Expected a canonical run ID')

/** Bind a single-revision local plan before dispatch. The ordinary AEXP plan
 * ID can recur across assignments. Commit this ID to the whole decision and
 * plan body so that a host receipt cannot silently move between them. */
export function bindRecommendationPlan(
  design: RecommendationWindow['design'], assignment: Assignment, plan: ExperienceContextPlan,
) {
  const key = recommendationDecisionDigest(design, assignment)
  if (!assignment.selected || !runId.safeParse(assignment.opportunityId).success)
    throw new Error('Plan does not match a measured recommendation')
  const bound = bindSinglePlan(design, assignment, plan, 'recommendation', key)
  if (bound.selections[0]!.experienceRef.digest !== assignment.selected.revisionDigest)
    throw new Error('Plan does not match a measured recommendation')
  return bound
}

/** Internal shared checks for both paths. Distinct namespaces keep their host receipts disjoint. */
export function bindSinglePlan(
  design: RecommendationWindow['design'], assignment: Assignment, plan: ExperienceContextPlan,
  channel: 'recommendation' | 'lookup', key: string,
) {
  if (plan.objectType !== 'experience_context_plan' || !validateProtocolObject(plan).ok ||
      plan.taskCapsuleDigest !== assignment.capsuleDigest || plan.policyDigest !== design.policyDigest ||
      plan.selections.length !== 1) throw new Error('Invalid single-revision plan for this task')
  const selection = plan.selections[0]!
  if (selection.requiredNegativeCase && !selection.sections.includes('cases'))
    throw new Error('Required counterexample missing from plan')
  const { digest, planId, ...body } = structuredClone(plan)
  return finalizeProtocolObject<ExperienceContextPlan>({
    ...body, planId: 'urn:aen:' + channel + '-plan:' + sha256(canonicalJson([key, body])).slice(7),
  })
}

export function checkObservation(plan: ExperienceContextPlan, o: ContextInjectionObservation) {
  const selection = plan.selections[0]!
  if (o.objectType !== 'context_injection_observation' || !validateProtocolObject(o).ok ||
      o.planId !== plan.planId || canonicalJson(o.experienceRef) !== canonicalJson(selection.experienceRef) ||
      canonicalJson(o.fetchedSections) !== canonicalJson(selection.sections) ||
      o.contentDigests.length !== selection.sections.length ||
      new Set(o.injectedSections).size !== o.injectedSections.length ||
      o.injectedSections.some(k => !o.fetchedSections.includes(k)) ||
      (selection.requiredNegativeCase && o.injectedSections.length && !o.injectedSections.includes('cases')) ||
      (!o.injectedSections.length && (o.estimatedTokens || o.actualTokens)) ||
      o.estimatedTokens > Math.min(selection.maxEstimatedTokens, plan.totalBudget.estimatedMaxTokens))
    throw new Error('Injection does not match delivered plan')
}

interface Trace {
  assignment: Assignment
  lastArrival: number
  lastOccurrence: number
  delivery: 'unknown' | 'undelivered' | 'delivered'
  plan?: ExperienceContextPlan
  opened: boolean
  observation?: ContextInjectionObservation
  response?: ReturnType<typeof checkedLocalMeasurement>
  rollback?: FeedbackEvent
}

function advance(trace: Trace, createdAt: string) {
  const occurred = Date.parse(time.parse(createdAt))
  if (occurred < trace.lastOccurrence || occurred > trace.lastArrival)
    throw new Error('Inconsistent local occurrence time')
  trace.lastOccurrence = occurred
}

/** Replay local append order for the push channel only. Independent task
 * grades always cover the full assignment roster, even after a rollback. */
export function auditRecommendationLifecycle(input: RecommendationWindow, events: readonly RecommendationEvent[]) {
  const evaluation = auditRecommendationWindow(input)
  const cutoff = Date.parse(input.asOf)
  const traces = new Map<string, Trace>()
  for (const assignment of input.assignments) {
    if (!assignment.selected) continue
    runId.parse(assignment.opportunityId)
    const key = recommendationDecisionDigest(input.design, assignment)
    const start = Date.parse(assignment.assignedAt)
    traces.set(key, { assignment, lastArrival: start, lastOccurrence: start, delivery: 'unknown', opened: false })
  }
  const injections = new Set<string>()
  for (const raw of events) {
    const arrival = Date.parse(time.parse(raw.receivedAt))
    if (arrival > cutoff) continue
    const e = eventSchema.parse(raw)
    const t = traces.get(e.decisionDigest)
    if (!t || arrival < t.lastArrival || t.rollback) throw new Error('Unexpected recommendation event')
    t.lastArrival = arrival
    if (e.kind === 'delivered' || e.kind === 'undelivered') {
      if (t.delivery !== 'unknown') throw new Error('Duplicate delivery result')
      t.delivery = e.kind
      if (e.kind === 'delivered') {
        const plan = bindRecommendationPlan(input.design, t.assignment, e.plan)
        if (plan.digest !== e.plan.digest) throw new Error('Unbound delivery plan')
        t.plan = plan
      }
      t.lastOccurrence = arrival
      continue
    }
    if (!t.plan) throw new Error('Missing delivery')
    if (e.kind === 'opened') {
      if (t.opened || t.response) throw new Error('Unexpected open')
      t.opened = true
      t.lastOccurrence = arrival
    } else if (e.kind === 'injection') {
      const o = e.observation
      if (!t.opened || t.response || t.observation || injections.has(o.injectionId))
        throw new Error('Unexpected or repeated injection')
      checkObservation(t.plan, o)
      advance(t, o.createdAt)
      injections.add(o.injectionId)
      t.observation = o
    } else {
      const f = e.feedback
      const measured = checkedLocalMeasurement(f, t.observation)
      if (measured.row.runId !== t.assignment.opportunityId ||
          canonicalJson(f.experienceRef) !== canonicalJson(t.plan.selections[0]!.experienceRef))
        throw new Error('Feedback belongs to another run or revision')
      advance(t, f.createdAt)
      if (f.decision === 'rolled_back') {
        if (t.response?.event.decision !== 'adopted' || !validRollback(t.response, measured))
          throw new Error('Rollback requires a matching adoption')
        t.rollback = f
      } else {
        if (t.response || !['adopted', 'rejected'].includes(f.decision))
          throw new Error('Unexpected response')
        if (f.decision === 'adopted' && (t.plan.extensions?.[purpose] !== 'adopt' ||
            !t.observation?.injectedSections.some(s => s === 'card' || s === 'recipe')))
          throw new Error('Adoption requires injected guidance and an adoption plan')
        t.response = measured
      }
    }
  }

  const counts = {
    deliveryUnknown: 0, undelivered: 0, delivered: 0, opened: 0, emptyInjection: 0,
    injected: 0, adopted: 0, rejected: 0, rolledBack: 0, harmful: 0,
  }
  const review: string[] = []
  for (const [key, t] of traces) {
    counts[t.delivery === 'unknown' ? 'deliveryUnknown' : t.delivery]++
    if (t.opened) counts.opened++
    if (t.observation) counts[t.observation.injectedSections.length ? 'injected' : 'emptyInjection']++
    if (t.response?.event.decision === 'adopted') counts.adopted++
    if (t.response?.event.decision === 'rejected') counts.rejected++
    if (t.rollback) counts.rolledBack++
    const harmful = t.response?.event.outcome === 'harmful' || t.rollback?.outcome === 'harmful'
    if (harmful) counts.harmful++
    if (harmful || t.rollback) review.push(key)
  }
  return { evaluation, counts, review }
}
