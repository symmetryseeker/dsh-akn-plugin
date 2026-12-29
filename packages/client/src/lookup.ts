import { lookupRequestSchema, type RecommendationRecord } from '@aen/local-store'
import {
  canonicalJson, sha256, type ContextInjectionObservation, type ExperienceContextPlan, type JsonRecord,
} from '@aen/protocol'
import { recommendationDecisionDigest, type RecommendationWindow } from './attribution.js'
import { bindSinglePlan, checkObservation } from './lifecycle.js'

type Assignment = RecommendationWindow['assignments'][number]
export type LookupRequest = Extract<RecommendationRecord, { kind: 'lookup_request' }>

/** A pull can choose a new revision, including one outside the initial push
 * shortlist. The host must authorize that revision and its dependencies. */
export function bindLookupPlan(
  design: RecommendationWindow['design'], assignment: Assignment, request: LookupRequest, plan: ExperienceContextPlan,
) {
  const start = lookupRequestSchema.parse(request)
  if (start.decisionDigest !== recommendationDecisionDigest(design, assignment) ||
      Date.parse(start.receivedAt) < Date.parse(assignment.assignedAt) ||
      (start.trigger === 'recommendation' && !assignment.selected))
    throw new Error('Lookup request does not match assignment')
  return bindSinglePlan(design, assignment, plan, 'lookup', sha256(canonicalJson(start)))
}

function meter() {
  return { requests: 0, pending: 0, read: 0, injected: 0, knownCost: 0, missingCost: 0 }
}

function arm() {
  return {
    assigned: 0, closed: 0, explicitZero: 0, tasksWithRequests: 0,
    ...meter(), miss: 0, failed: 0, skipped: 0, meanCost: null as number | null,
    triggers: { agent: meter(), recommendation: meter(), unknown: meter() },
  }
}

interface Activity {
  assignment: Assignment
  last: number
  opened: boolean
  closed: boolean
  count: number
  pending: number
  cost: number
}

function addCost(total: number, amount: number) {
  const sum = total + amount
  if (!Number.isFinite(sum)) throw new Error('Lookup cost overflow')
  return sum
}

/** Called after the push events and independent grades have been validated.
 * Attribution stays at the assignment level. A link describes a host-recorded
 * trigger, not the counterfactual effect of the reminder. */
export function auditLookups(
  input: RecommendationWindow, records: readonly RecommendationRecord[],
  resolve: (digest: string) => JsonRecord, requireReadable: (digest: string) => void,
  injectionIds: Set<string>,
) {
  const arms = { pull: arm(), push: arm() }
  const tasks = new Map<string, Activity>()
  for (const assignment of input.assignments) {
    arms[assignment.arm].assigned++
    tasks.set(recommendationDecisionDigest(input.design, assignment), {
      assignment, last: Date.parse(assignment.assignedAt), opened: false, closed: false,
      count: 0, pending: 0, cost: 0,
    })
  }
  const ids = new Set<string>()
  const pending = new Map<string, LookupRequest>()
  for (const row of records) {
    if (row.kind !== 'opened' && row.kind !== 'lookup_request' && row.kind !== 'lookup_stop' &&
        row.kind !== 'lookup_read' && row.kind !== 'lookup_close') continue
    const t = tasks.get(row.decisionDigest)
    const at = Date.parse(row.receivedAt)
    if (!t || at < t.last) throw new Error('Unmatched or reordered lookup')
    t.last = at
    if (row.kind === 'opened') {
      t.opened = true
      continue
    }
    if (t.closed) throw new Error('Lookup log already closed')
    const group = arms[t.assignment.arm]
    if (row.kind === 'lookup_close') {
      if (row.requests !== t.count || t.pending) throw new Error('Incomplete lookup log')
      t.closed = true
      group.closed++
      if (!t.count) group.explicitZero++
      continue
    }
    if (row.kind === 'lookup_request') {
      if (ids.has(row.requestId) || (row.trigger === 'recommendation' && !t.opened))
        throw new Error('Repeated lookup ID or missing recommendation open')
      ids.add(row.requestId)
      pending.set(row.requestId, row)
      if (!t.count) group.tasksWithRequests++
      t.count++
      t.pending++
      for (const m of [group, group.triggers[row.trigger]]) {
        m.requests++
        m.pending++
      }
      continue
    }

    const start = pending.get(row.requestId)
    if (!start || start.decisionDigest !== row.decisionDigest) throw new Error('Unmatched lookup outcome')
    pending.delete(row.requestId)
    t.pending--
    const meters = [group, group.triggers[start.trigger]]
    if (row.cost !== null) t.cost = addCost(t.cost, row.cost)
    for (const m of meters) {
      m.pending--
      if (row.cost === null) m.missingCost++
      else m.knownCost = addCost(m.knownCost, row.cost)
    }
    if (row.kind === 'lookup_stop') {
      group[row.outcome]++
      continue
    }
    const plan = resolve(row.planDigest) as unknown as ExperienceContextPlan
    const bound = bindLookupPlan(input.design, t.assignment, start, plan)
    if (bound.digest !== plan.digest) throw new Error('Lookup plan belongs to another request')
    requireReadable(bound.selections[0]!.experienceRef.digest)
    const o = resolve(row.observationDigest) as unknown as ContextInjectionObservation
    checkObservation(bound, o)
    const created = Date.parse(o.createdAt)
    if (!Number.isFinite(created) || created < Date.parse(start.receivedAt) || created > at ||
        injectionIds.has(o.injectionId)) throw new Error('Reused or mistimed lookup receipt')
    injectionIds.add(o.injectionId)
    for (const m of meters) {
      m.read++
      if (o.injectedSections.length) m.injected++
    }
  }

  // Lookup metering is a breakdown of the all-in grade, never a second debit.
  for (const grade of input.receipts) {
    if (grade.cost === null) continue
    const task = tasks.get(grade.decisionDigest)!
    const tolerance = Math.max(task.cost, grade.cost) * Number.EPSILON * (task.count + 1)
    if (task.cost - grade.cost > tolerance) throw new Error('Lookup subtotal exceeds all-in task cost')
  }
  for (const group of Object.values(arms)) {
    if (group.assigned && group.closed === group.assigned && !group.missingCost)
      group.meanCost = group.knownCost / group.assigned
  }
  const delta = arms.pull.meanCost === null || arms.push.meanCost === null
    ? null : arms.push.meanCost - arms.pull.meanCost
  return { arms, incrementalLookupCost: delta }
}
