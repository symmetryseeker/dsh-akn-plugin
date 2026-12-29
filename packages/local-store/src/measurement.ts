import type { LocalEvidenceStore } from './index.js'
import { LOCAL_NOTES } from './note-history.js'
import {
  canonicalJson, cardSection, finalizeProtocolObject, sha256, validateProtocolObject,
  type ContextInjectionObservation, type Digest, type ExperienceRevision, type FeedbackEvent,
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

// A private revision can be re-projected even after it has been superseded.
// Compare its immutable card, never today's rollback or retest overlays. The
// receiver does not store peer content; preserve structural checks for those
// receipts and for historical references with no resolvable note.
type NoteContent = { experienceId: string, revision: number, card: Digest, recipe: Digest | undefined }

function matchesNoteContent(store: LocalEvidenceStore, observation: ContextInjectionObservation,
  cache = new Map<Digest, NoteContent | null>()) {
  const ref = observation.experienceRef
  let content = cache.get(ref.digest)
  if (content === undefined) {
    const note = store.getByDigest(ref.digest) as ExperienceRevision | undefined
    content = note?.objectType === 'experience_revision' && note.namespace === LOCAL_NOTES &&
      note.governance.visibility === 'private' ? {
        experienceId: note.experienceId, revision: note.revision, card: sha256(canonicalJson(cardSection(note))),
        recipe: note.recipe && sha256(canonicalJson(note.recipe)),
      } : null
    cache.set(ref.digest, content)
  }
  if (!content) return true
  return ref.experienceId === content.experienceId && ref.revision === content.revision &&
    observation.fetchedSections.every((key, i) => (key !== 'card' && key !== 'recipe') ||
      content[key] === observation.contentDigests[i])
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

export function validRollback(initial: MeasuredEvent, rollback: MeasuredEvent) {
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
    } else if (!validRollback({ event, row }, current) && !validRollback(current, { event, row })) {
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
      !matchesNoteContent(store, injection) || (event.decision === 'adopted' && !injection.injectedSections.length)) {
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
        const receipt = linkedReceipt(store, other)
        if (receipt && deliveryKey(receipt) === deliveryKey(injection)) {
          throw new Error('Injection observation already belongs to another measured run')
        }
      }
    }
    return !prior
  })
  return { feedbackDigest: prior ?? event.digest, ...(prior && { duplicate: true }) }
}

function linkedReceipt(store: LocalEvidenceStore, event: FeedbackEvent) {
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
  return store.localFeedbackFor(event.experienceRef.digest).some(previous => {
    if (!sameRevision(event, previous)) return false
    const receipt = linkedReceipt(store, previous)
    return receipt?.injectedSections.length && matchesNoteContent(store, receipt)
  })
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

/** Validate a local run without importing it. A linked pointer must resolve
 * to the exact host receipt, even for rejections and later rollbacks. */
export function checkedLocalMeasurement(event: FeedbackEvent, observation?: ContextInjectionObservation) {
  assertLocal(event)
  const row = readMeasurement(event)
  if (!row) throw new Error('Invalid local measurement identity')
  const links = markers(event)
  if (links.length && (!observation || links.length !== 1 ||
      links[0] !== injectionPrefix + observation.digest || !matches(event, observation)))
    throw new Error('Invalid measurement receipt')
  if (event.decision === 'adopted' && (!links.length || !observation?.injectedSections.length))
    throw new Error('Adoption requires an injection receipt')
  return { event, row }
}

export type ReportEvent = MeasuredEvent & { delivery?: Digest, receipt?: Digest, injected: boolean, guidance: boolean }

// Reports see the whole store. Search reads only a note's trace. A runId can
// span revisions, so search also checks that identity globally before ranking.
export function readMeasurementHistory(
  store: LocalEvidenceStore,
  events: Iterable<FeedbackEvent>,
  digest?: string,
  cohort?: Set<string>,
) {
  const counts = {
    feedback: 0, adopted: 0, adoptedWithInjection: 0, harmful: 0, rolledBack: 0,
    peerFeedback: 0, peerHelpful: 0, peerHarmful: 0, peerRolledBack: 0,
  }
  const receipts = new Set<string>()
  const runs = new Map<string, ReportEvent[]>()
  const owners = new Map<Digest, string>()
  const conflicts = new Set<Digest>()
  const notes = new Map<Digest, NoteContent | null>()
  for (const event of events) {
    const row = readMeasurement(event)
    const included = cohort ? !!row && cohort.has(row.runId) : !digest || event.experienceRef.digest === digest
    const receipt = (included || row) && event.sharingScope === 'local' ? linkedReceipt(store, event) : undefined
    // A conflicting owner still exists when its content fails verification.
    // Do not let filtering or a bad digest turn another claimant into proof.
    const identity = receipt && deliveryKey(receipt)
    if (row && identity) {
      const owner = owners.get(identity)
      if (owner && owner !== row.runId) conflicts.add(identity)
      owners.set(identity, row.runId)
    }
    const key = receipt && matchesNoteContent(store, receipt, notes) ? identity : undefined
    const injection = receipt?.injectedSections.length ? key : undefined
    if (row && (!cohort || included)) {
      const history = runs.get(row.runId) ?? []
      const guidance = !!receipt?.injectedSections.some(k => k === 'card' || k === 'recipe')
      history.push({ event, row, ...(identity && { delivery: identity }), ...(key && { receipt: key }),
        injected: !!injection, guidance })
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
  return { counts, injected: receipts.size, runs, conflicts }
}

// No positive result transfers to another revision. A shared trace cannot
// regain preference by changing a failed or disputed note's title or tags.
export function localAdoptionResult(store: LocalEvidenceStore, experience: ExperienceRevision) {
  const events = store.localNoteFeedback(experience).filter(event => event.extensions?.[measurementKey] !== undefined)
  const { runs, conflicts } = readMeasurementHistory(store, events)
  let corrected = false
  for (const [run, history] of runs) {
    const adoption = history.find(({ event }) => event.decision === 'adopted')
    if (!adoption) continue
    const { event, row, receipt, guidance } = adoption
    if (history.length !== 1 || !receipt || !guidance || conflicts.has(receipt) ||
        store.feedbackById(measurementId(run), measurementId(run, true)).filter(readMeasurement).length !== 1) {
      return 'conflict'
    }
    if (row.after === false) return 'failed'
    if (event.experienceRef.digest === experience.digest && row.after && row.before === false) corrected = true
  }
  return corrected ? 'corrected' : undefined
}
