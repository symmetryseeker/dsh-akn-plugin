import { z } from 'zod'
import { canonicalJson, sha256, type Digest, type ContextInjectionObservation,
  type ExperienceContextPlan, type FeedbackEvent } from '@aen/protocol'
import type { LocalEvidenceStore, RecommendationRecord } from '@aen/local-store'
import type { RecommendationWindow } from './attribution.js'
import { auditRecommendationLifecycle, type RecommendationEvent } from './lifecycle.js'
import { auditLookups } from './lookup.js'

export type { RecommendationRecord } from '@aen/local-store'

export interface JournalRequest {
  /** Stable local UUID. Resupply the same frozen design and ordered roster after restart. */
  windowId: string
  design: RecommendationWindow['design']
  assignments: RecommendationWindow['assignments']
  asOf: string
  /** Omit to replay an existing checkpoint. Supply [] to seal a window with no new receipts. */
  append?: readonly RecommendationRecord[]
}

export interface JournalAccess {
  scopeDigest: string
  receiverDigest: string
  /** Fresh host decision, including permissions on the whole dependency closure. */
  readable: ReadonlySet<string>
}

function unavailable(): never { throw new Error('Recommendation checkpoint unavailable') }

/** Local only. Recheck current access even for a replay of an old checkpoint.
 * AEXP objects must already be in the evidence store. This index never saves
 * or reimports them and cannot fill in an absent grade from self-reports. */
export function auditStoredRecommendation(
  store: Pick<LocalEvidenceStore, 'recommendationCheckpoint' | 'getByDigest'>,
  request: JournalRequest, access: JournalAccess,
) {
  const { windowId, design, assignments, asOf, append } = request
  if (access.scopeDigest !== design.scopeDigest || access.receiverDigest !== design.receiverDigest) unavailable()
  const id = z.uuid().parse(windowId).toLowerCase()
  const stream = sha256(canonicalJson([design.scopeDigest, design.receiverDigest, id]))
  const roster = sha256(canonicalJson([design, assignments]))
  const required = new Set(assignments.flatMap(a => [a.capsuleDigest, ...a.candidates.map(c => c.revisionDigest)]))
  for (const digest of required) if (!access.readable.has(digest)) unavailable()

  return store.recommendationCheckpoint({
    stream, roster, asOf, ...(append === undefined ? {} : { append }),
  }, (entries, deleted) => {
    function requireReadable(digest: string) {
      if (!access.readable.has(digest) || deleted(digest as Digest)) unavailable()
    }
    function resolve(digest: string) {
      requireReadable(digest)
      const object = store.getByDigest(digest as Digest)
      if (!object || object.digest !== digest) unavailable()
      return object
    }
    for (const digest of required) requireReadable(digest)
    const events: RecommendationEvent[] = []
    const receipts: RecommendationWindow['receipts'] = []
    for (const row of entries) {
      const { decisionDigest, receivedAt, kind } = row
      const base = { decisionDigest, receivedAt }
      if (kind === 'grade') {
        receipts.push({ ...base, passed: row.passed, cost: row.cost })
      } else if (kind === 'opened' || kind === 'undelivered') {
        events.push({ ...base, kind })
      } else if ('objectDigest' in row) {
        const object = resolve(row.objectDigest)
        // The lifecycle audit checks the AEXP schema, digest and all joins.
        switch (kind) {
          case 'delivered':
            events.push({ ...base, kind, plan: object as unknown as ExperienceContextPlan })
            break
          case 'injection':
            events.push({ ...base, kind, observation: object as unknown as ContextInjectionObservation })
            break
          case 'feedback':
            events.push({ ...base, kind, feedback: object as unknown as FeedbackEvent })
            break
        }
      }
    }
    const window = { design, assignments, receipts, asOf }
    const result = auditRecommendationLifecycle(window, events)
    const injected = new Set(events.flatMap(e => e.kind === 'injection' ? [e.observation.injectionId] : []))
    const lookups = auditLookups(window, entries, resolve, requireReadable, injected)
    return { ...result, lookups }
  })
}
