import {
  canonicalJson, sha256, validateProtocolObject, type Digest, type ExperienceRevision,
} from '@aen/protocol'

type Claim = ExperienceRevision['claims'][number]

// An index facet, never a trust level or permission to apply a constraint.
function classify(revision: ExperienceRevision, claim: Claim) {
  if (claim.mode === 'constraint' || claim.type === 'safety_constraint') return 'constraint'
  if (revision.kind === 'negative_result') return 'counterexample'
  if (claim.mode === 'causal' || claim.type === 'failure_cause') return 'judgment'
  if (claim.type === 'strategy_works') return 'experience'
  return 'knowledge'
}

/**
 * Local index of one already-authorized AEXP claim. The host supplies a fresh,
 * principal-specific allowlist after checking upstream dependencies, withdrawal
 * and retention. Never use this projection as a read capability or a prompt.
 */
export function projectKnowledgeClaim(
  revision: ExperienceRevision, claimId: string, readable: ReadonlySet<Digest>, asOf: Date,
) {
  const now = asOf.getTime()
  if (!Number.isFinite(now)) throw new Error('Invalid projection time')
  if (revision.objectType !== 'experience_revision' || !readable.has(revision.digest)
    || !validateProtocolObject(revision).ok) return null
  const matches = revision.claims.filter(c => c.claimId === claimId)
  const claim = matches[0]
  if (matches.length !== 1 || !claim) return null

  const created = Date.parse(revision.createdAt)
  const retention = revision.governance.retention
  const deadlines = [revision.applicability.expiresAt, claim.scope.expiresAt, retention?.expiresAt]
    .filter(t => t !== undefined).map(t => Date.parse(t))
  if (retention?.maxDays !== undefined) deadlines.push(created + retention.maxDays * 86_400_000)
  if (!Number.isFinite(created) || created > now ||
      deadlines.some(t => !Number.isFinite(t) || t <= now)) return null

  const dependencies = new Set([
    ...revision.evidenceRefs, ...revision.artifactRefs, ...claim.supportingEvidenceRefs,
    ...claim.contradictingEvidenceRefs, ...(claim.artifactRefs ?? []),
    ...revision.relations.flatMap(r => [r.target, ...(r.evidenceRefs ?? [])]),
    ...(revision.supersedes ? [revision.supersedes] : []),
  ].map(ref => ref.digest))
  for (const digest of dependencies) if (!readable.has(digest)) return null

  return {
    ref: { revisionDigest: revision.digest, claimId },
    category: classify(revision, claim),
    declaredLevel: claim.evidenceLevel,
    scopeDigest: sha256(canonicalJson([revision.applicability, claim.scope])),
    expiresAtMs: deadlines.length ? Math.min(...deadlines) : null,
    supporting: [...new Set(claim.supportingEvidenceRefs.map(r => r.digest))],
    contradicting: [...new Set(claim.contradictingEvidenceRefs.map(r => r.digest))],
    dependencies: [...dependencies],
  } as const
}
