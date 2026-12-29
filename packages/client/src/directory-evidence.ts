import type { LocalEvidenceStore } from '@aen/local-store'
import {
  canonicalJson, cardSection, matchExperience, matchScope, sha256, validateProtocolObject,
  type Digest, type ExperienceContextPlan, type ExperienceRevision, type JsonRecord,
  type MatchContext, type TaskCapsule, type TraceEvidenceBundle,
} from '@aen/protocol'
import { resolveRoots, type DirectoryAccess } from './directory.js'

type Selection = ExperienceContextPlan['selections'][number]
type Snapshot = ReturnType<LocalEvidenceStore['directorySnapshot']>

export interface EvidenceRequest {
  scopeDigest: Digest
  receiverDigest: Digest
  claim: { revisionDigest: Digest; claimId: string }
  capsule: TaskCapsule
  plan: ExperienceContextPlan
}

/** Issued by a trusted local host for an exact plan. Permission to check
 * provenance does not grant access to the bodies of referenced evidence. */
export interface EvidenceAccess extends DirectoryAccess {
  maxDepth: 'L2'
  planDigest: Digest
  claimId: string
  allowedSections: ReadonlySet<Selection['sections'][number]>
  excerptDigests: ReadonlySet<Digest>
  maxBytes: number
  estimatedMaxTokens: number
  expiresAtMs: number
  context?: MatchContext['context']
}

function matchesTask(snapshot: Snapshot, request: EvidenceRequest, access: EvidenceAccess) {
  const { capsule, claim } = request
  const query = capsule.abstractIntent?.trim()
  if (!query || capsule.riskClass !== 'read_only') return false
  const input: MatchContext = {
    query, taskFamilies: capsule.taxonomy, ...(access.context && { context: access.context }),
  }
  const compatibility = matchScope({
    taskFamilies: capsule.taxonomy,
    ...(capsule.modelSelector && { modelSelectors: [capsule.modelSelector] }),
    ...(capsule.harnessCapabilities && { requiredCapabilities: capsule.harnessCapabilities }),
  }, input)
  if (compatibility !== 'exact' && compatibility !== 'compatible') return false
  // The snapshot was built from this root alone. A revision-level section
  // cannot safely drop a sibling claim, or a warning inherited from a source.
  for (const node of snapshot.objects.values()) {
    if (node.ref.objectType !== 'experience_revision') continue
    const r = node.object as unknown as ExperienceRevision
    const match = matchExperience(r, input, snapshot.now)
    if (!match || match.compatibility === 'unknown' || match.claims.length !== r.claims.length ||
        r.task.riskClass !== 'read_only' || r.recipe?.steps.some(s => s.riskClass !== 'read_only') ||
        r.governance.redactionReport.residualRisk !== 'low' ||
        r.governance.safetyLabels.some(s => s === 'local-rollback-or-harm' || s === 'local-retest-required') ||
        r.claims.some(c => !capsule.taxonomy.some(f =>
          c.scope.taskFamilies.includes(f) && r.applicability.taskFamilies.includes(f)))) return false
    // A single-revision plan cannot carry a different revision's counterexample.
    if (r.digest !== claim.revisionDigest && (r.kind === 'negative_result' || r.cases?.length)) return false
  }
  return true
}

function projectEvidence(
  snapshot: Snapshot, r: ExperienceRevision, target: ExperienceRevision['claims'][number],
  selected: Selection, access: EvidenceAccess,
) {
  const evidence: JsonRecord[] = []
  const refs = [...r.evidenceRefs, ...target.supportingEvidenceRefs, ...target.contradictingEvidenceRefs]
  if (selected.sections.includes('recipe'))
    for (const step of r.recipe?.steps ?? []) refs.push(...(step.evidenceRefs ?? []))
  if (selected.sections.includes('cases'))
    for (const pair of r.cases ?? []) refs.push(...pair.positive.traceEvidenceRefs, ...pair.negative.traceEvidenceRefs)
  for (const ref of new Map(refs.map(e => [e.digest, e])).values()) {
    const entry: JsonRecord = { digest: ref.digest, objectType: ref.objectType }
    const object = snapshot.objects.get(ref.digest)?.object
    if (!object) return null
    if (object.objectType === 'trace_evidence' && access.excerptDigests.has(ref.digest)) {
      const trace = object as unknown as TraceEvidenceBundle
      if (trace.disclosure === 'redacted_excerpt' && trace.redaction.humanReviewed &&
          trace.redaction.residualRisk === 'low') {
        // Never pass through the trace, local locator, session or extension fields.
        entry.excerpts = trace.excerpts.map(({ mediaType, content }) => ({ mediaType, content }))
      }
    }
    evidence.push(entry)
  }
  return evidence
}

function inspect(store: LocalEvidenceStore, request: EvidenceRequest, access: EvidenceAccess | null) {
  const { scopeDigest, receiverDigest, claim, capsule, plan } = request
  const selected = plan.selections[0]!
  if (!access || access.maxDepth !== 'L2' || access.scopeDigest !== scopeDigest ||
      access.receiverDigest !== receiverDigest || access.policyDigest !== plan.policyDigest ||
      access.planDigest !== plan.digest || access.claimId !== claim.claimId ||
      !Number.isSafeInteger(access.expiresAtMs) || access.expiresAtMs <= Date.now() ||
      !access.roots.has(claim.revisionDigest) ||
      selected.sections.some(k => !access.allowedSections.has(k)) ||
      !Number.isSafeInteger(access.maxBytes) || !Number.isSafeInteger(access.estimatedMaxTokens)) return null

  const roots = new Set([claim.revisionDigest])
  const snapshot = store.directorySnapshot(roots, access.readable)
  const item = resolveRoots(snapshot, { ...access, roots })[0]
  if (!item || item.hasConflict || !matchesTask(snapshot, request, access)) return null
  const r = item.revision
  const target = r.claims.find(c => c.claimId === claim.claimId)
  const ref = selected.experienceRef
  if (!target || ref.experienceId !== r.experienceId || ref.revision !== r.revision || ref.digest !== r.digest ||
      (item.hasCounterexample && (!selected.requiredNegativeCase || !selected.sections.includes('cases'))) ||
      (selected.requiredNegativeCase && !selected.sections.includes('cases'))) return null

  const sections: JsonRecord = {}
  for (const section of selected.sections) {
    switch (section) {
      case 'card':
        sections.card = {
          ...cardSection(r), constraints: r.task.constraints,
          excludedConditions: [...(r.applicability.excludedConditions ?? []), ...(target.scope.excludedConditions ?? [])],
          stopConditions: r.recipe?.stopConditions ?? [],
          claim: {
            claimId: target.claimId, statement: target.statement, declaredLevel: target.evidenceLevel,
            assumptions: target.assumptions, falsificationConditions: target.falsificationConditions,
            supporting: [...new Set(target.supportingEvidenceRefs.map(e => e.digest))],
          },
        }
        break
      case 'recipe':
        if (!r.recipe) return null
        sections.recipe = r.recipe
        break
      case 'cases':
        if (!r.cases?.length || r.cases.some(p => !p.negative.outcomeSummary.trim() ||
            p.negative.redaction.residualRisk !== 'low' || p.positive.redaction.residualRisk !== 'low')) return null
        sections.cases = r.cases
        break
      case 'evidence': {
        const projection = projectEvidence(snapshot, r, target, selected, access)
        if (!projection) return null
        sections.evidence = projection
        break
      }
      default: return null
    }
  }
  const json = canonicalJson(sections)
  const bytes = Buffer.byteLength(json, 'utf8')
  const estimatedTokens = Math.ceil(bytes / 4)
  if (Date.now() >= Math.min(access.expiresAtMs, Date.parse(capsule.expiresAt))) return null
  if (bytes > Math.min(access.maxBytes, plan.totalBudget.maxBytes ?? Infinity) ||
      estimatedTokens > Math.min(access.estimatedMaxTokens, plan.totalBudget.estimatedMaxTokens, selected.maxEstimatedTokens))
    return 'budget' as const
  return { contentDigest: sha256(json), bytes, estimatedTokens, sections }
}

/** Local verification only. Preflight returns no section bodies. Each read
 * requests fresh host authority and resolves the dependencies again. */
export function prepareDirectoryEvidence(
  store: LocalEvidenceStore, input: EvidenceRequest, current: () => EvidenceAccess | null,
) {
  const result = preflightEvidence(store, input, current)
  return result === 'budget' ? null : result
}

/** Local audit only. A budget refusal is distinguished only after authorization. */
export function preflightEvidence(
  store: LocalEvidenceStore, input: EvidenceRequest, current: () => EvidenceAccess | null,
) {
  const request = structuredClone(input)
  const { scopeDigest, receiverDigest, claim, capsule, plan } = request
  if (![scopeDigest, receiverDigest].every(d => typeof d === 'string' && /^sha256:[0-9a-f]{64}$/.test(d)) ||
      capsule.objectType !== 'task_capsule' || !validateProtocolObject(capsule).ok ||
      !Number.isFinite(Date.parse(capsule.expiresAt)) || Date.parse(capsule.expiresAt) <= Date.now() ||
      plan.objectType !== 'experience_context_plan' || !validateProtocolObject(plan).ok ||
      plan.taskCapsuleDigest !== capsule.digest || plan.selections.length !== 1 ||
      plan.selections[0]!.experienceRef.digest !== claim.revisionDigest ||
      !plan.selections[0]!.sections.includes('card') ||
      plan.extensions?.['https://aen.dev/extensions/aen/context-purpose'] !== 'verify' ||
      plan.extensions?.['https://aen.dev/extensions/aen/untrusted-content'] !== true) return null
  const preview = inspect(store, request, current())
  if (!preview || preview === 'budget') return preview
  const { contentDigest, bytes, estimatedTokens } = preview
  return {
    contentDigest, bytes, estimatedTokens,
    read() {
      const fresh = inspect(store, request, current())
      if (!fresh || fresh === 'budget' || fresh.contentDigest !== contentDigest) return null
      return {
        experienceRef: { ...plan.selections[0]!.experienceRef }, sections: fresh.sections,
        provenance: { source: 'local', untrusted: true, purpose: 'verify', contentDigest } as const,
      }
    },
  }
}
