import { z } from 'zod'
import { ABS_PROFILES } from '@aen/evaluation'
import { canonicalJson, finalizeProtocolObject, sha256, toObjectRef, type ExperienceRevision, type JsonRecord } from '@aen/protocol'
import { hasDeclaredCapabilities, LOCAL_NOTES, noteStrategyKey, type LocalEvidenceStore } from '@aen/local-store'
import { assertNoHazardousInstructions, assertNoRestrictedContent } from '@aen/promotion'
import { capabilityNames, capabilitySelectors, riskClass } from '../../mcp/src/note-input.js'

export const note = z.object({
  family: z.string().min(1).max(80),
  title: z.string().min(1).max(150),
  strategy: z.string().min(1).max(1500),
  avoid: z.string().min(1).max(500),
  riskClass: riskClass.optional().describe('Highest risk of the recommended steps. Omit only when unknown.'),
  requiredCapabilities: capabilityNames.optional().describe('Required capabilities such as status.read. Use [] for confirmed none, omit if unknown.'),
  tags: z.array(z.string().min(1).max(60)).max(8).default([]),
  supersedes: z.string().regex(/^sha256:[0-9a-f]{64}$/).optional()
    .describe('When explicitly revising an existing note, supply its latest digest.'),
}).strict()

// One local authoring event. Never represent a note as a successful run or a live host Manifest.
export function recordNote(store: LocalEvidenceStore, value: unknown) {
  const { supersedes, ...n } = note.parse(value)
  if (!ABS_PROFILES.some(p => p[1] === n.family)) throw new Error('Use a family from aen abs list')
  assertNoRestrictedContent(n, 'local note')
  assertNoHazardousInstructions(n, 'local note')
  const sessionDigest = sha256(canonicalJson(n))
  const sameStrategy = store.latestLocalNote(noteStrategyKey(n))
  const prior = supersedes ? store.inspect(supersedes)?.object as ExperienceRevision | undefined : sameStrategy
  if (supersedes && (!prior || prior.objectType !== 'experience_revision' || prior.namespace !== LOCAL_NOTES ||
      prior.governance.visibility !== 'private' || prior.task.taxonomy[0] !== n.family)) {
    throw new Error('Expected the exact digest of a private local note in the same family')
  }
  const id = prior?.experienceId ?? 'urn:aen:note:' + sessionDigest.slice(7)
  if (prior && store.inspect(id)?.summary.digest !== prior.digest) {
    throw new Error('An updated note already exists. Supply the latest digest to revise it.')
  }
  if (sameStrategy && prior?.digest === sameStrategy.digest &&
      prior.title === n.title && prior.summary === n.strategy && prior.outOfScopeUses[0] === n.avoid &&
      canonicalJson(prior.task.taxonomy.slice(1)) === canonicalJson(n.tags) &&
      hasDeclaredCapabilities(prior) === (n.requiredCapabilities !== undefined)) return prior.digest
  const revision = (prior?.revision ?? 0) + 1
  const eventId = id + ':v' + revision
  const now = new Date().toISOString()
  const actor = { actorId: 'urn:aen:actor:local-editor', type: 'human' }
  const range = { fromSeq: 0, toSeq: 0 }
  // AEXP requires a concrete risk. Use its conservative upper bound when unspecified.
  const risk = n.riskClass ?? 'destructive'
  const requiredCapabilities = capabilitySelectors(n.requiredCapabilities ?? [])
  const task = { taxonomy: [n.family,...n.tags], intent: n.title, riskClass: risk, constraints: [], acceptance: [] }
  const scope = { taskFamilies: [n.family], requiredCapabilities }
  const redaction = { scannerVersions: { 'aen-local': '0.1' }, transformations: [], residualRisk: 'unknown', humanReviewed: false }
  const finalize = (x: JsonRecord) => finalizeProtocolObject<JsonRecord>({ protocolVersion: '0.1', ...x })
  const episodeId = eventId + ':authoring'
  const gap = finalize({
    objectType: 'evidence_gap_report', reportId: eventId + ':gap', episodeId, generatedAt: now,
    maximumEvidenceLevel: 'H0', conflicts: [], missing: [{ field: 'runObservation', reason: 'not_recorded',
      consequence: 'Authored guidance only. No measured outcome.' }],
  })
  const episode = finalize({ objectType: 'task_episode', episodeId, sessionDigest, eventRange: range,
    task, boundaryReasons: ['explicit_local_authoring'], outcome: 'unknown', evidenceGapReportRef: toObjectRef(gap) })
  const trace = finalize({ objectType: 'trace_evidence', evidenceId: eventId + ':event', eventRange: range,
    episodeDigest: episode.digest, excerpts: [], disclosure: 'metadata', redaction,
    source: { harness: 'aen-local-editor', sessionDigest, schemaNamespace: 'urn:aen:local-note',
      mappingProfile: 'manual-authoring', mappingVersion: '0.1' } })
  const evidenceRefs = [toObjectRef(trace)]
  const experience = finalize({
    objectType: 'experience_revision', experienceId: id, revision, createdAt: now,
    ...(prior && { supersedes: { experienceId: id, revision: prior.revision, digest: prior.digest } }),
    kind: 'execution_strategy', namespace: LOCAL_NOTES, publisher: actor, languages: ['und'],
    title: n.title, summary: n.strategy, intendedUses: [n.title], outOfScopeUses: [n.avoid],
    knownLimitations: ['H0. Unverified local guidance.'], knownFailureModes: [n.avoid], task,
    relations: [{ type: 'derived_from', target: toObjectRef(episode) }],
    claims: [{ claimId: id + '#guidance', type: 'strategy_works', mode: 'observational', statement: n.strategy,
      evidenceLevel: 'H0', scope, supportingEvidenceRefs: evidenceRefs, contradictingEvidenceRefs: [],
      falsificationConditions: [n.avoid], assumptions: [] }],
    applicability: scope, evidenceRefs, artifactRefs: [],
    recipe: { strategy: n.strategy, checkpoints: [], fallbacks: [], stopConditions: [n.avoid],
      preconditions: requiredCapabilities.map(({path}) => ({
        checkId: 'requires-' + path, description: 'Confirm capability ' + path, required: true,
      })),
      steps: [{ stepId: 'review', instruction: n.strategy, riskClass: risk, requiredCapabilities }] },
    governance: { visibility: 'private', owner: actor, dataClasses: ['internal'], redistribution: 'none',
      sourcePolicy: 'local-authoring-only', redactionReport: redaction,
      safetyLabels: ['unverified','no-automatic-execution', n.riskClass ? 'declared-risk:' + risk : 'risk-unspecified',
        n.requiredCapabilities === undefined ? 'capabilities-unspecified' : 'capabilities-declared'] },
  })
  store.putBatch({ objects: [gap,episode,trace,experience].map(object => ({ object, role: 'local_authoring' })) })
  return experience.digest as string
}
