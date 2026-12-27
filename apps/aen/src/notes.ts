import { z } from 'zod'
import { ABS_PROFILES } from '@aen/evaluation'
import { canonicalJson, finalizeProtocolObject, sha256, toObjectRef, type JsonRecord } from '@aen/protocol'
import type { LocalEvidenceStore } from '@aen/local-store'
import { assertNoHazardousInstructions, assertNoRestrictedContent } from '@aen/promotion'
import { capabilityNames, capabilitySelectors, riskClass } from '../../mcp/src/note-input.js'

export const note = z.object({
  family: z.string().min(1).max(80),
  title: z.string().min(1).max(150),
  strategy: z.string().min(1).max(1500),
  avoid: z.string().min(1).max(500),
  riskClass: riskClass.optional().describe('Highest risk of the recommended steps. Omit only when unknown.'),
  requiredCapabilities: capabilityNames.optional().describe('Capabilities required to use the strategy, e.g. status.read.'),
  tags: z.array(z.string().min(1).max(60)).max(8).default([]),
}).strict()

// One local authoring event. Never represent a note as a successful run or a live host Manifest.
export function recordNote(store: LocalEvidenceStore, value: unknown) {
  const n = note.parse(value)
  if (!ABS_PROFILES.some(p => p[1] === n.family)) throw new Error('Use a family from aen abs list')
  assertNoRestrictedContent(n, 'local note')
  assertNoHazardousInstructions(n, 'local note')
  const sessionDigest = sha256(canonicalJson(n))
  const id = 'urn:aen:note:' + sessionDigest.slice(7)
  const existing = store.inspect(id)
  if (existing) return existing.summary.digest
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
  const episodeId = id + ':authoring'
  const gap = finalize({
    objectType: 'evidence_gap_report', reportId: id + ':gap', episodeId, generatedAt: now,
    maximumEvidenceLevel: 'H0', conflicts: [], missing: [{ field: 'runObservation', reason: 'not_recorded',
      consequence: 'Authored guidance only. No measured outcome.' }],
  })
  const episode = finalize({ objectType: 'task_episode', episodeId, sessionDigest, eventRange: range,
    task, boundaryReasons: ['explicit_local_authoring'], outcome: 'unknown', evidenceGapReportRef: toObjectRef(gap) })
  const trace = finalize({ objectType: 'trace_evidence', evidenceId: id + ':event', eventRange: range,
    episodeDigest: episode.digest, excerpts: [], disclosure: 'metadata', redaction,
    source: { harness: 'aen-local-editor', sessionDigest, schemaNamespace: 'urn:aen:local-note',
      mappingProfile: 'manual-authoring', mappingVersion: '0.1' } })
  const evidenceRefs = [toObjectRef(trace)]
  const experience = finalize({
    objectType: 'experience_revision', experienceId: id, revision: 1, createdAt: now,
    kind: 'execution_strategy', namespace: 'local.aen.notes', publisher: actor, languages: ['und'],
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
      safetyLabels: ['unverified','no-automatic-execution', n.riskClass ? 'declared-risk:' + risk : 'risk-unspecified'] },
  })
  store.putBatch({ objects: [gap,episode,trace,experience].map(object => ({ object, role: 'local_authoring' })) })
  return experience.digest as string
}
