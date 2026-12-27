import { z } from 'zod'
import { ABS_PROFILES } from '@aen/evaluation'
import { canonicalJson, digestContent, finalizeProtocolObject, sha256, toObjectRef, type Digest, type ExperienceRevision, type JsonRecord } from '@aen/protocol'
import { hasDeclaredCapabilities, LOCAL_NOTES, noteKeyForRevision, noteStrategyKey,
  type LocalEvidenceStore, type LocalLearningSource } from '@aen/local-store'
import { assertNoHazardousInstructions, assertNoRestrictedContent } from '@aen/promotion'
import { capabilityNames, capabilitySelectors, riskClass } from '../../mcp/src/note-input.js'

export const note = z.object({
  family: z.string().min(1).max(80),
  title: z.string().min(1).max(150),
  strategy: z.string().min(1).max(1500),
  avoid: z.string().min(1).max(500),
  riskClass: riskClass.optional().describe('Highest risk of the recommended steps. Omit only when unknown.'),
  requiredCapabilities: capabilityNames.optional().describe('Required capabilities such as status.read. Use [] for confirmed none, omit if unknown.'),
  tags: z.array(z.string().min(1).max(60)).max(8).optional(),
  supersedes: z.string().regex(/^sha256:[0-9a-f]{64}$/).optional()
    .describe('When explicitly revising an existing note, supply its latest digest.'),
}).strict()

// MCP advertises a single object. Both entry points enforce the two strict
// forms below so a partial strategy edit cannot silently become a rename.
export const draftInput = note.partial({ family: true, title: true, strategy: true, avoid: true })
const metadataEdit = draftInput.pick({ supersedes: true, title: true, tags: true })
  .required({ supersedes: true }).refine(edit => edit.title !== undefined || edit.tags !== undefined)
const draft = z.union([note, metadataEdit])
const editor = { actorId: 'urn:aen:actor:local-editor', type: 'human' }

export interface LearningOrigin extends LocalLearningSource {
  signal: string
  checkpoint: string
}

export function recordNote(store: LocalEvidenceStore, value: unknown) {
  return writeNote(store, value).digest
}

export function recordLearnedNote(store: LocalEvidenceStore, value: unknown, origin: LearningOrigin) {
  const result = writeNote(store, value, origin)
  const experience = store.getByDigest(result.digest) as ExperienceRevision
  return { ...result, sourceAdded: result.created || !!result.sourceAdded,
    reportedCorrections: store.localLearningSupport(experience) }
}

// Both paths author private guidance. A reported check is not a measured trial.
function writeNote(store: LocalEvidenceStore, value: unknown, origin?: LearningOrigin):
    { created: boolean, digest: Digest, sourceAdded?: boolean } {
  const { supersedes, ...n } = draft.parse(value)
  const partial = !('family' in n)
  if (!partial && !ABS_PROFILES.some(p => p[1] === n.family)) throw new Error('Use a family from aen abs list')
  assertNoRestrictedContent(n, 'local note')
  assertNoHazardousInstructions(n, 'local note')
  // A new run cannot revise, reopen or upgrade any existing note, even after rejection.
  if (origin && supersedes) throw new Error('Only manual edits can revise a note')
  const key = partial ? undefined : noteStrategyKey(n)
  const prior = supersedes ? store.inspect(supersedes)?.object as ExperienceRevision | undefined
    : key ? store.latestLocalNote(key) : undefined
  if (origin && prior) return { created: false, digest: prior.digest,
    sourceAdded: store.recordLocalLearningSource(prior, origin) }
  if (supersedes && (!prior || prior.objectType !== 'experience_revision' || prior.namespace !== LOCAL_NOTES ||
      prior.governance.visibility !== 'private' || (!partial && prior.task.taxonomy[0] !== n.family))) {
    throw new Error('Expected the exact digest of a private local note in the same family')
  }
  if (prior && store.inspect(prior.experienceId)?.summary.digest !== prior.digest) {
    throw new Error('An updated note already exists. Supply the latest digest to revise it.')
  }
  if (partial || (prior && noteKeyForRevision(prior) === key &&
      prior.summary === n.strategy && prior.outOfScopeUses[0] === n.avoid &&
      hasDeclaredCapabilities(prior) === (n.requiredCapabilities !== undefined))) {
    if (!prior) throw new Error('Metadata edits require an existing note')
    // Keep the original episode and evidence graph. An edit is not a new run.
    const title = n.title ?? prior.title
    const taxonomy = n.tags ? [prior.task.taxonomy[0], ...n.tags] : prior.task.taxonomy
    if (title === prior.title && canonicalJson(taxonomy) === canonicalJson(prior.task.taxonomy)) {
      return { created: false, digest: prior.digest }
    }
    const object = finalizeProtocolObject<ExperienceRevision>({
      ...digestContent(prior), createdAt: new Date().toISOString(), revision: prior.revision + 1,
      supersedes: { experienceId: prior.experienceId, revision: prior.revision, digest: prior.digest },
      publisher: editor, governance: { ...prior.governance, owner: editor },
      title, intendedUses: [title], task: { ...prior.task, intent: title, taxonomy },
    })
    store.putBatch({ objects: [{ object, role: 'local_authoring' }] })
    return { created: true, digest: object.digest }
  }
  const sessionDigest = origin?.sourceDigest ?? sha256(canonicalJson({ tags: [], ...n }))
  const id = prior?.experienceId ?? 'urn:aen:note:' + sessionDigest.slice(7)
  const revision = (prior?.revision ?? 0) + 1
  const eventId = id + ':v' + revision
  const now = new Date().toISOString()
  const actor = origin ? { actorId: 'urn:aen:actor:local-learner', type: 'service' } : editor
  const range = origin ? { fromSeq: origin.fromSeq, toSeq: origin.verificationSeq } : { fromSeq: 0, toSeq: 0 }
  // AEXP requires a concrete risk. Use its conservative upper bound when unspecified.
  const risk = n.riskClass ?? 'destructive'
  const requiredCapabilities = capabilitySelectors(n.requiredCapabilities ?? [])
  const task = { taxonomy: [n.family,...(n.tags ?? [])], intent: n.title, riskClass: risk,
    constraints: origin ? [origin.signal] : [],
    acceptance: origin ? [{ id: 'verify', description: origin.checkpoint, required: true }] : [] }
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
    task, boundaryReasons: [origin?.trigger ?? 'explicit_local_authoring'], outcome: 'unknown', evidenceGapReportRef: toObjectRef(gap) })
  const trace = finalize({ objectType: 'trace_evidence', evidenceId: eventId + ':event', eventRange: range,
    episodeDigest: episode.digest, excerpts: [], disclosure: 'metadata', redaction,
    ...(origin && { extensions: { 'https://aen.dev/extensions/aen/local-learning': {
      trigger: origin.trigger, correctionSeq: origin.correctionSeq, verificationSeq: origin.verificationSeq,
    } } }),
    source: origin ? { harness: 'aen-local-learner', sessionDigest, schemaNamespace: 'urn:aen:structured-run',
      mappingProfile: 'reported-verification', mappingVersion: '0.1' }
      : { harness: 'aen-local-editor', sessionDigest, schemaNamespace: 'urn:aen:local-note',
        mappingProfile: 'manual-authoring', mappingVersion: '0.1' } })
  const evidenceRefs = [toObjectRef(trace)]
  const experience = finalize({
    objectType: 'experience_revision', experienceId: id, revision, createdAt: now,
    ...(prior && { supersedes: { experienceId: id, revision: prior.revision, digest: prior.digest } }),
    kind: 'execution_strategy', namespace: LOCAL_NOTES, publisher: actor, languages: ['und'],
    title: n.title, summary: n.strategy, intendedUses: [n.title], outOfScopeUses: [n.avoid],
    knownLimitations: ['H0. Unverified local guidance.', ...(prior?.task.acceptance.length
      ? ['Strategy or prerequisites changed. Previous checks do not carry over. Review before approval.'] : [])],
    knownFailureModes: [n.avoid], task,
    relations: [{ type: 'derived_from', target: toObjectRef(episode) }],
    claims: [{ claimId: id + '#guidance', type: 'strategy_works', mode: 'observational', statement: n.strategy,
      evidenceLevel: 'H0', scope, supportingEvidenceRefs: evidenceRefs, contradictingEvidenceRefs: [],
      falsificationConditions: [n.avoid], assumptions: [] }],
    applicability: scope, evidenceRefs, artifactRefs: [],
    recipe: { strategy: n.strategy, fallbacks: [], stopConditions: [n.avoid],
      checkpoints: origin ? [{ checkId: 'verify', description: origin.checkpoint, required: true }] : [],
      preconditions: [
        ...(origin ? [{ checkId: 'signal', description: origin.signal, required: true }] : []),
        ...requiredCapabilities.map(({path}) => ({
          checkId: 'requires-' + path, description: 'Confirm capability ' + path, required: true,
        })),
      ],
      steps: [{ stepId: 'review', instruction: n.strategy, riskClass: risk, requiredCapabilities }] },
    governance: { visibility: 'private', owner: actor, dataClasses: ['internal'], redistribution: 'none',
      sourcePolicy: 'local-authoring-only', redactionReport: redaction,
      safetyLabels: ['unverified','no-automatic-execution', n.riskClass ? 'declared-risk:' + risk : 'risk-unspecified',
        n.requiredCapabilities === undefined ? 'capabilities-unspecified' : 'capabilities-declared'] },
  })
  const inserted = store.putBatch({
    objects: [gap,episode,trace,experience].map(object => ({ object, role: 'local_authoring' })),
  }, origin && key ? () => !store.latestLocalNote(key) : undefined)
  // Another importer won the first write. Attach to its immutable graph.
  if (!inserted.length) return writeNote(store, value, origin)
  return { created: true, digest: experience.digest as Digest }
}
