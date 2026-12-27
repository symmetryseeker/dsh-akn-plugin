import { summarizeReuseOutcomes } from '@aen/client'
import type { LocalEvidenceStore } from '@aen/local-store'
import {
  finalizeProtocolObject, sha256, validateProtocolObject,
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

function measurementId(runId: string) {
  return `urn:aen:feedback:run:${sha256(runId.toLowerCase()).slice(7)}`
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
    feedbackId: measurementId(row.runId),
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

export function saveFeedback(store: LocalEvidenceStore, event: FeedbackEvent, injection?: ContextInjectionObservation): void {
  assertLocal(event)
  const links = markers(event)
  if (injection === undefined) {
    if (links.length || event.decision === 'adopted') throw new Error('Missing injection observation')
  } else if (links.length !== 1 || links[0] !== injectionPrefix + injection.digest || !matches(event, injection) ||
      (event.decision === 'adopted' && !injection.injectedSections.length)) {
    throw new Error('Invalid or mismatched injection observation')
  }
  const input = event.extensions?.[measurementKey]
  if (input !== undefined) {
    const row = normalize(event, input)
    if (event.feedbackId !== measurementId(row.runId)) throw new Error('Invalid measurement identity')
    const existing = store.inspect(event.feedbackId)
    if (existing && existing.summary.digest !== event.digest) throw new Error('Duplicate measurement runId')
  }
  store.putBatch({ objects: [
    ...(injection ? [{ object: injection, role: 'local_context_injection' }] : []),
    { object: event, role: 'local_consumer_feedback' },
  ] })
}

function injectedReceipt(store: LocalEvidenceStore, event: FeedbackEvent) {
  const links = markers(event)
  if (links.length !== 1) return
  const digest = links[0]!.slice(injectionPrefix.length)
  if (!exactDigest.test(digest)) return
  const receipt = store.getByDigest(digest as Digest) as ContextInjectionObservation | undefined
  if (receipt && receipt.digest === digest && matches(event, receipt) && receipt.injectedSections.length) return digest
}

function readMeasurement(event: FeedbackEvent) {
  const input = event.extensions?.[measurementKey]
  if (event.sharingScope !== 'local' || input === undefined) return
  try {
    const row = normalize(event, input)
    if (event.feedbackId === measurementId(row.runId)) return row
  } catch {
    // An invalid extension on an imported event cannot suppress a rollback.
    return
  }
}

/** Local host reports are descriptive. Peer signals never enter the paired
 * measurements, local receipt counts, or evidence levels. */
export function reuseReport(store: LocalEvidenceStore, digest?: string) {
  if (digest !== undefined && !exactDigest.test(digest)) throw new Error('Expected an exact experience digest')
  const counts = {
    feedback: 0, adopted: 0, adoptedWithInjection: 0, harmful: 0, rolledBack: 0,
    peerFeedback: 0, peerHelpful: 0, peerHarmful: 0, peerRolledBack: 0,
  }
  const receipts = new Set<string>()
  const runs = new Map<string, Measurement>()
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const ref of store.listObjects('feedback')) {
    const event = store.getByDigest(ref.digest) as FeedbackEvent
    const included = digest === undefined || event.experienceRef.digest === digest
    // Parallel writers and imports can bypass the pre-write uniqueness check.
    // A conflict across revisions must also be excluded in a filtered report.
    const row = readMeasurement(event)
    if (row) {
      if (seen.has(row.runId) && (included || runs.has(row.runId))) duplicates.add(row.runId)
      seen.add(row.runId)
      if (included) runs.set(row.runId, row)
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
    const receipt = injectedReceipt(store, event)
    if (receipt) receipts.add(receipt)
    if (event.decision === 'adopted') {
      counts.adopted++
      if (receipt) counts.adoptedWithInjection++
    }
  }
  for (const id of duplicates) runs.delete(id)
  return {
    ...counts, injected: receipts.size, measuredRuns: runs.size, duplicateRuns: duplicates.size,
    summary: summarizeReuseOutcomes([...runs.values()]),
  }
}
