import { summarizeReuseOutcomes } from '@aen/client'
import type { LocalEvidenceStore } from '@aen/local-store'
import {
  canonicalJson, finalizeProtocolObject, sha256, validateProtocolObject,
  type ContextInjectionObservation, type Digest, type FeedbackEvent,
} from '@aen/protocol'
import { z } from 'zod'

const measurementKey = 'https://aen.dev/extensions/aen/local-measurement-v1'
const injectionPrefix = 'context_injection:'
const exactDigest = /^sha256:[0-9a-f]{64}$/

export const measurementSchema = z.strictObject({
  runId: z.uuid(),
  before: z.boolean().optional(),
  after: z.boolean().optional(),
  extraCost: z.number().nonnegative().optional(),
  rolledBack: z.boolean().optional(),
})
export type Measurement = z.infer<typeof measurementSchema>

function assertLocal(event: FeedbackEvent) {
  if (event.objectType !== 'feedback' || event.sharingScope !== 'local' || !validateProtocolObject(event).ok) {
    throw new Error('Expected valid private local feedback')
  }
}

// One immutable initial report and at most one terminal rollback per task.
// The original ID remains readable for all v5 events, including standalone rollbacks.
function measurementId(runId: string, rollback = false) {
  return `urn:aen:feedback:run:${sha256(runId.toLowerCase()).slice(7)}${rollback ? ':rollback' : ''}`
}

function normalize(event: FeedbackEvent, input: unknown): Measurement {
  const measurement = measurementSchema.parse(input)
  const rollback = event.decision === 'rolled_back'
  if (measurement.rolledBack !== undefined && measurement.rolledBack !== rollback) {
    throw new Error('rolledBack must agree with the explicit rolled_back feedback decision')
  }
  return { ...measurement, runId: measurement.runId.toLowerCase(), ...(rollback && { rolledBack: true }) }
}

export function withMeasurement(event: FeedbackEvent, measurement?: Measurement): FeedbackEvent {
  if (measurement === undefined) return event
  assertLocal(event)
  if (event.extensions?.[measurementKey] !== undefined) throw new Error('Feedback already has a measurement')
  const row = normalize(event, measurement)
  const { digest, ...draft } = event
  return finalizeProtocolObject<FeedbackEvent>({
    ...draft,
    feedbackId: measurementId(row.runId, row.rolledBack),
    extensions: { ...event.extensions, [measurementKey]: row },
  })
}

function markers(event: FeedbackEvent) {
  return (event.reasonCodes ?? []).filter(code => code.startsWith(injectionPrefix))
}

// A reason code is only a pointer. Require the matching, digest-checked host
// observation and coherent section receipts even for data imported out of band.
function matches(event: FeedbackEvent, observation: ContextInjectionObservation) {
  if (observation.objectType !== 'context_injection_observation' || !validateProtocolObject(observation).ok) return false
  const { experienceRef: ref, fetchedSections, injectedSections } = observation
  const fetched = new Set(fetchedSections)
  return ref.digest === event.experienceRef.digest && ref.experienceId === event.experienceRef.experienceId &&
    ref.revision === event.experienceRef.revision && fetched.size > 0 && fetched.size === fetchedSections.length &&
    fetchedSections.every(section => ['card', 'recipe', 'cases', 'evidence'].includes(section)) &&
    fetched.size === observation.contentDigests.length && new Set(injectedSections).size === injectedSections.length &&
    injectedSections.every(section => fetched.has(section)) &&
    (injectedSections.length > 0 || (observation.actualTokens ?? 0) === 0)
}

type MeasuredEvent = { event: FeedbackEvent, row: Measurement }

function sameRevision(a: FeedbackEvent, b: FeedbackEvent) {
  const x = a.experienceRef, y = b.experienceRef
  return x.digest === y.digest && x.revision === y.revision && x.experienceId === y.experienceId
}

// A token-count correction changes the content digest, not the delivery.
// Legacy SDKs reused injectionId for the same plan at different times.
function deliveryKey(receipt: ContextInjectionObservation) {
  const { experienceId, revision, digest } = receipt.experienceRef
  return sha256(canonicalJson([experienceId, revision, digest, receipt.injectionId, Date.parse(receipt.createdAt)]))
}

function follows(initial: MeasuredEvent, rollback: MeasuredEvent) {
  return !initial.row.rolledBack && rollback.row.rolledBack &&
    rollback.event.feedbackId === measurementId(initial.row.runId, true) &&
    sameRevision(initial.event, rollback.event) &&
    (initial.row.before === undefined || rollback.row.before === undefined ||
      initial.row.before === rollback.row.before)
}

// MCP assigns a fresh timestamp even to a retry. Compare the immutable payload
// and return the original digest so callers never get a pointer to a discarded event.
function payload({ createdAt, digest, feedbackId, ...rest }: FeedbackEvent) {
  return canonicalJson(rest)
}

function priorDelivery(store: LocalEvidenceStore, current: MeasuredEvent) {
  const id = measurementId(current.row.runId)
  const history = store.feedbackById(id, id + ':rollback')
  let prior: Digest | undefined
  for (const event of history) {
    const row = readMeasurement(event)
    if (!row) throw new Error('Invalid stored measurement')
    if (Boolean(row.rolledBack) === Boolean(current.row.rolledBack)) {
      if (prior || payload(current.event) !== payload(event)) throw new Error('Duplicate measurement runId')
      prior = event.digest
    } else if (!follows({ event, row }, current) && !follows(current, { event, row })) {
      throw new Error('Duplicate measurement runId')
    }
  }
  if (!prior && history.length && !current.row.rolledBack) throw new Error('Cannot reopen a rolled-back run')
  return prior
}

export function saveFeedback(store: LocalEvidenceStore, event: FeedbackEvent, injection?: ContextInjectionObservation) {
  assertLocal(event)
  const links = markers(event)
  if (injection === undefined) {
    if (links.length || event.decision === 'adopted') throw new Error('Missing injection observation')
  } else if (links.length !== 1 || links[0] !== injectionPrefix + injection.digest || !matches(event, injection) ||
      (event.decision === 'adopted' && !injection.injectedSections.length)) {
    throw new Error('Invalid or mismatched injection observation')
  }
  const row = readMeasurement(event)
  if (event.extensions?.[measurementKey] !== undefined && !row) throw new Error('Invalid measurement identity')
  let prior: Digest | undefined
  store.putBatch({ objects: [
    ...(injection ? [{ object: injection, role: 'local_context_injection' }] : []),
    { object: event, role: 'local_consumer_feedback' },
  ] }, () => {
    if (row) prior = priorDelivery(store, { event, row })
    if (!prior && row && injection) {
      for (const other of store.feedbackForReceipt(event.experienceRef.digest, injection.injectionId, injectionPrefix)) {
        const previous = readMeasurement(other)
        if (!previous || previous.runId === row.runId || !sameRevision(other, event)) continue
        const receipt = verifiedReceipt(store, other)
        if (receipt && deliveryKey(receipt) === deliveryKey(injection)) {
          throw new Error('Injection observation already belongs to another measured run')
        }
      }
    }
    return !prior
  })
  return { feedbackDigest: prior ?? event.digest, ...(prior && { duplicate: true }) }
}

function verifiedReceipt(store: LocalEvidenceStore, event: FeedbackEvent) {
  const links = markers(event)
  if (links.length !== 1) return
  const digest = links[0]!.slice(injectionPrefix.length)
  if (!exactDigest.test(digest)) return
  const receipt = store.getByDigest(digest as Digest) as ContextInjectionObservation | undefined
  if (receipt && receipt.digest === digest && matches(event, receipt)) return receipt
}

// Stores upgraded from v5 have no read fingerprints. A verified historical
// injection for this exact revision is sufficient for a local adverse report.
export function hasPriorInjection(store: LocalEvidenceStore, event: FeedbackEvent) {
  return store.localFeedbackFor(event.experienceRef.digest).some(previous =>
    sameRevision(event, previous) && verifiedReceipt(store, previous)?.injectedSections.length)
}

function readMeasurement(event: FeedbackEvent) {
  const input = event.extensions?.[measurementKey]
  if (event.sharingScope !== 'local' || input === undefined) return
  try {
    const row = normalize(event, input)
    if (event.feedbackId === measurementId(row.runId) ||
        (row.rolledBack && event.feedbackId === measurementId(row.runId, true))) return row
  } catch {
    // An invalid extension on an imported event cannot suppress a rollback.
    return
  }
}

type ReportEvent = MeasuredEvent & { receipt?: Digest, injected: boolean }

// A preselected roster keeps misses and absent reports observable. These rows
// are local report inputs only. They never produce feedback or fake revisions.
function parseCohort(input: unknown) {
  const byReason = { not_searched: 0, no_match: 0, blocked: 0, unavailable: 0, withdrawn: 0 }
  const schema = z.strictObject({
    runIds: z.array(z.uuid()).min(1),
    withoutCard: z.array(measurementSchema.omit({ rolledBack: true }).extend({
      reason: z.enum(['not_searched', 'no_match', 'blocked', 'unavailable', 'withdrawn']),
    })).default([]),
  })
  const { runIds, withoutCard } = schema.parse(input)
  const ids = new Set(runIds.map(id => id.toLowerCase()))
  if (ids.size !== runIds.length) throw new Error('Duplicate cohort runId')
  const seen = new Set<string>()
  const noCard = withoutCard.map(({ reason, runId, ...values }) => {
    const id = runId.toLowerCase()
    if (!ids.has(id)) throw new Error('No-card outcome outside the cohort')
    if (seen.has(id)) throw new Error('Duplicate no-card runId')
    seen.add(id)
    byReason[reason]++
    return { ...values, runId: id, rolledBack: false }
  })
  return { ids, noCard, byReason }
}

function coverageOnly({ before, after, ...coverage }: Measurement) {
  return coverage
}

function summarizeRuns(runs: Iterable<ReportEvent[]>, conflicts: Set<Digest>, digest?: string, noCard: Measurement[] = []) {
  const initial: Measurement[] = [...noCard]
  const tasks: Measurement[] = [...noCard]
  const reuse: Measurement[] = noCard.map(coverageOnly)
  const withoutAdoption: Measurement[] = [...noCard]
  const stages = { measured: noCard.length, fetched: 0, injected: 0, adopted: 0, retained: 0, rolledBack: 0 }
  const fetched = (item: ReportEvent) => !!item.receipt && !conflicts.has(item.receipt)
  const injected = (item: ReportEvent) => item.injected && fetched(item)
  let duplicateRuns = 0
  let ambiguousReceiptRuns = 0
  let decreasingCostRuns = 0
  let amended = false
  for (const history of runs) {
    if (digest && !history.some(item => item.event.experienceRef.digest === digest)) continue
    // A standalone rollback has no initial adoption to infer.
    const first = history.find(item => !item.row.rolledBack) ?? history[0]!
    let final = first.row
    if (history.length > 1) {
      const last = history.find(item => item.row.rolledBack)
      if (history.length !== 2 || !last || !follows(first, last)) {
        duplicateRuns++
        continue
      }
      amended = true
      // Missing final acceptance stays unknown. Costs are cumulative host totals.
      const { after, ...baseline } = first.row
      final = { ...baseline, ...last.row }
      if (first.row.extraCost !== undefined && last.row.extraCost !== undefined && last.row.extraCost < first.row.extraCost) {
        // Keep the safety signal and the known lower bound on cumulative cost.
        final.extraCost = first.row.extraCost
        decreasingCostRuns++
      }
    }
    initial.push(first.row)
    tasks.push(final)

    // Each stage counts runs, never feedback events. A receipt on a later
    // rollback cannot retroactively validate an unverified adoption.
    stages.measured++
    if (history.some(item => item.receipt && conflicts.has(item.receipt))) ambiguousReceiptRuns++
    if (history.some(fetched)) stages.fetched++
    if (history.some(injected)) stages.injected++
    if (final.rolledBack) stages.rolledBack++
    const adopted = first.event.decision === 'adopted' && injected(first)
    if (adopted) stages.adopted++
    else withoutAdoption.push(final)
    if (adopted && !final.rolledBack) {
      stages.retained++
      reuse.push(final)
    } else {
      // Preserve the full denominator, cost and rollback coverage. Only a
      // retained adoption supplies an acceptance pair to the reuse summary.
      reuse.push(coverageOnly(final))
    }
  }
  return { tasks, report: {
    measuredRuns: tasks.length, duplicateRuns, stages,
    ...(ambiguousReceiptRuns && { ambiguousReceiptRuns }),
    ...(decreasingCostRuns && { decreasingCostRuns }),
    ...(amended && { initialSummary: summarizeReuseOutcomes(initial) }),
    taskSummary: summarizeReuseOutcomes(tasks),
    withoutAdoptionSummary: summarizeReuseOutcomes(withoutAdoption),
    summary: summarizeReuseOutcomes(reuse),
  } }
}

/** Descriptive host outcomes only. Peer signals never enter local measurements,
 * receipt counts or evidence levels. Even retained adoption cannot prove causality. */
export function reuseReport(store: LocalEvidenceStore, digest?: string, cohortInput?: unknown) {
  if (digest !== undefined && !exactDigest.test(digest)) throw new Error('Expected an exact experience digest')
  if (digest && cohortInput !== undefined) throw new Error('A cohort cannot be filtered by experience')
  const cohort = cohortInput === undefined ? undefined : parseCohort(cohortInput)
  const counts = {
    feedback: 0, adopted: 0, adoptedWithInjection: 0, harmful: 0, rolledBack: 0,
    peerFeedback: 0, peerHelpful: 0, peerHarmful: 0, peerRolledBack: 0,
  }
  const receipts = new Set<string>()
  const runs = new Map<string, ReportEvent[]>()
  const owners = new Map<Digest, string>()
  const conflicts = new Set<Digest>()
  for (const event of store.feedbackEvents()) {
    const row = readMeasurement(event)
    const included = cohort ? !!row && cohort.ids.has(row.runId) : !digest || event.experienceRef.digest === digest
    const receipt = (included || row) && event.sharingScope === 'local' ? verifiedReceipt(store, event) : undefined
    const key = receipt && deliveryKey(receipt)
    const injection = receipt?.injectedSections.length ? key : undefined
    // Identify ambiguous historical receipts before filtering. Selecting one
    // task out of several claimants cannot turn the receipt into proof.
    if (row && key) {
      const owner = owners.get(key)
      if (owner && owner !== row.runId) conflicts.add(key)
      owners.set(key, row.runId)
    }
    if (row && (!cohort || included)) {
      const history = runs.get(row.runId) ?? []
      history.push({ event, row, ...(key && { receipt: key }), injected: !!injection })
      runs.set(row.runId, history)
    }
    if (!included) continue
    if (event.sharingScope === 'team') {
      counts.peerFeedback++
      if (event.outcome === 'helpful') counts.peerHelpful++
      if (event.outcome === 'harmful') counts.peerHarmful++
      if (event.decision === 'rolled_back') counts.peerRolledBack++
      continue
    }
    if (event.sharingScope !== 'local') continue
    counts.feedback++
    if (event.outcome === 'harmful') counts.harmful++
    if (event.decision === 'rolled_back') counts.rolledBack++
    if (injection) receipts.add(injection)
    if (event.decision === 'adopted') {
      counts.adopted++
      if (injection) counts.adoptedWithInjection++
    }
  }
  if (cohort) {
    if (cohort.noCard.some(row => runs.has(row.runId))) throw new Error('Task has both feedback and a no-card outcome')
    const { report, tasks } = summarizeRuns(runs.values(), conflicts, undefined, cohort.noCard)
    if (report.duplicateRuns) throw new Error('Conflicting feedback for an enrolled run')
    const planned = cohort.ids.size
    const missingReports = planned - report.measuredRuns
    // Bound after - before using just the known outcomes. For example, a
    // baseline failure with unknown follow-up cannot have regressed.
    let lower = -missingReports, upper = missingReports
    for (const row of tasks) {
      lower += Number(row.after ?? false) - Number(row.before ?? true)
      upper += Number(row.after ?? true) - Number(row.before ?? false)
    }
    return { ...counts, injected: receipts.size, ...report, cohort: {
      planned, rosterDigest: sha256(canonicalJson([...cohort.ids].sort())),
      withFeedback: runs.size, withoutCard: cohort.noCard.length, byReason: cohort.byReason,
      missingReports, unpaired: planned - report.taskSummary.paired,
      netChangeBounds: [lower / planned, upper / planned],
    } }
  }
  return { ...counts, injected: receipts.size, ...summarizeRuns(runs.values(), conflicts, digest).report }
}
