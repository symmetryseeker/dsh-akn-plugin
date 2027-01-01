import { z } from 'zod'
import type { LocalEvidenceStore } from '@aen/local-store'
import {
  canonicalJson, sha256, type Digest, type EvidenceGapReport, type TaskEpisode, type TraceEvidenceBundle,
} from '@aen/protocol'
import { advicePlanDigest, compareActionEffects, type AdviceCalls } from './action-effects.js'
import { resolveRoots } from './directory.js'
import { prepareDirectoryEvidence, type EvidenceAccess, type EvidenceRequest } from './directory-evidence.js'
import { prepareExposureReview, type ExposureReceipt } from './exposure-review.js'

const id = z.string().regex(/^sha256:[a-f0-9]{64}$/)
const verdict = z.enum(['supported', 'refuted', 'unknown'])
const receipt = z.strictObject({
  checkDigest: id, verifier: id, prior: verdict, contextual: verdict,
  validFromMs: z.int().nonnegative(), expiresAtMs: z.int().positive(),
})

export type ChallengeReceipt = z.input<typeof receipt>

export interface EvidenceChallenge {
  nonce: Digest
  material: EvidenceRequest
  materialContent: Digest
  witness: EvidenceRequest
  witnessContent: Digest
  receiverGroup: Digest
  reviewers: Digest[]
  verifier: Digest
  prior: Digest
  contextual: Digest
}

/** Trusted host input. Grants cover this specific pair of answers and verification purpose.
 * Provider IDs and trace IDs both map to complete, host-resolved upstream source groups. */
export interface ChallengeAccess {
  challengeDigest: Digest
  material: EvidenceAccess
  witness: EvidenceAccess | null
  origins: ReadonlyMap<Digest, ReadonlySet<Digest>>
}

export function evidenceChallengeDigest(c: EvidenceChallenge): Digest {
  const ref = (r: EvidenceRequest) => [r.scopeDigest, r.receiverDigest, r.capsule.digest, r.claim, r.plan.digest]
  return sha256(canonicalJson(['aen.local.challenge.v1', c.nonce, ref(c.material), c.materialContent,
    ref(c.witness), c.witnessContent, c.receiverGroup, c.reviewers, c.verifier, c.prior, c.contextual]))
}

type Snapshot = ReturnType<LocalEvidenceStore['directorySnapshot']>

// Traverse the full declared closure, including non-listed ancestors. A separate
// read permission is needed on each side even though the snapshot is shared.
function lineage(snapshot: Snapshot, request: EvidenceRequest, access: EvidenceAccess,
                 origins: ChallengeAccess['origins']) {
  const root = request.claim.revisionDigest
  const item = resolveRoots(snapshot, { ...access, roots: new Set([root]) }).find(x => x.revision.digest === root)
  if (!item || item.hasConflict || item.hasCounterexample) return null
  const claim = item.revision.claims.find(x => x.claimId === request.claim.claimId)
  if (!claim || !claim.supportingEvidenceRefs.length ||
      claim.supportingEvidenceRefs.some(x => x.objectType !== 'trace_evidence')) return null
  const support = claim.supportingEvidenceRefs.map(x => x.digest).sort()
  if (new Set(support).size !== support.length) return null
  const seen = new Set<Digest>()
  const keys = new Set<string>()
  const bindings: [Digest, Digest[]][] = []
  const pending = [root]
  while (pending.length) {
    const digest = pending.pop()!
    if (seen.has(digest)) continue
    seen.add(digest)
    const entry = snapshot.objects.get(digest)
    if (!entry || !access.readable.has(digest)) return null
    keys.add(digest)
    if (entry.ref.objectType === 'experience_revision') keys.add('revision-family/' + entry.ref.refId)
    if (entry.ref.objectType === 'evidence_gap_report') {
      const gap = entry.object as unknown as EvidenceGapReport
      if (gap.missing.length || gap.conflicts.length) return null
    }
    if (entry.ref.objectType === 'trace_evidence') {
      const trace = entry.object as unknown as TraceEvidenceBundle
      const episode = snapshot.objects.get(trace.episodeDigest)?.object as unknown as TaskEpisode | undefined
      const groups = origins.get(digest)
      if (!episode || episode.objectType !== 'task_episode' ||
          episode.sessionDigest !== trace.source.sessionDigest || !groups?.size) return null
      keys.add('session/' + trace.source.sessionDigest)
      for (const excerpt of trace.excerpts) keys.add('excerpt/' + excerpt.sourceDigest)
      bindings.push([digest, [...groups].sort()])
      for (const group of groups) keys.add('origin/' + id.parse(group))
    }
    for (const dependency of entry.dependencies) pending.push(dependency.digest)
  }
  if (!support.every(d => seen.has(d))) return null
  return { support, keys, bindings }
}

function witnessCheck(store: LocalEvidenceStore, c: EvidenceChallenge, grant: ChallengeAccess, action = false) {
  const w = grant.witness
  if (!w || !c.witness.plan.selections[0]?.sections.includes('evidence')) return null
  const projection = prepareDirectoryEvidence(store, c.witness, () => w)
  if (projection?.contentDigest !== c.witnessContent) return null
  const snapshot = store.directorySnapshot(
    new Set([c.material.claim.revisionDigest, c.witness.claim.revisionDigest]),
    new Set([...grant.material.readable, ...w.readable]),
  )
  const left = lineage(snapshot, c.material, grant.material, grant.origins)
  const right = lineage(snapshot, c.witness, w, grant.origins)
  if (!left || !right) return null
  for (const participant of [c.receiverGroup, ...c.reviewers]) {
    const groups = grant.origins.get(participant)
    if (!groups?.size) return null
    left.bindings.push([participant, [...groups].sort()])
    for (const group of groups) left.keys.add('origin/' + id.parse(group))
  }
  if (action) {
    // A different provider ID alone cannot establish separate provenance.
    const groups = grant.origins.get(c.verifier)
    if (!groups?.size) return null
    right.bindings.push([c.verifier, [...groups].sort()])
    for (const group of groups) right.keys.add('origin/' + id.parse(group))
  }
  for (const key of right.keys) if (left.keys.has(key)) return null
  if (Date.now() >= Math.min(grant.material.expiresAtMs, w.expiresAtMs, Date.parse(c.material.capsule.expiresAt)))
    return null
  // The verifier looks up its own attestation by this commitment. It gets no vote
  // counts, candidate text, article, excerpt, or capability to read the directory.
  return sha256(canonicalJson([action ? 'aen.local.action-check.v1' : 'aen.local.check.v1',
    grant.challengeDigest, projection.contentDigest,
    left.support, right.support, left.bindings, right.bindings]))
}

function bindChallenge(
  store: LocalEvidenceStore, input: EvidenceChallenge, current: () => ChallengeAccess | null,
) {
  const c = structuredClone(input)
  const { material: m, witness: w, receiverGroup, reviewers, verifier, prior, contextual } = c
  for (const d of [c.nonce, c.materialContent, c.witnessContent, prior, contextual, verifier]) id.parse(d)
  if (m.capsule.digest !== w.capsule.digest || m.scopeDigest !== w.scopeDigest ||
      m.receiverDigest !== w.receiverDigest || m.plan.policyDigest !== w.plan.policyDigest ||
      [receiverGroup, ...reviewers].includes(verifier)) throw new Error('Mismatched challenge')
  const challengeDigest = evidenceChallengeDigest(c)

  function live() {
    const grant = current()
    if (!grant || grant.challengeDigest !== challengeDigest ||
        prepareDirectoryEvidence(store, m, () => grant.material)?.contentDigest !== c.materialContent)
      throw new Error('Challenge unavailable')
    return grant
  }

  return { c, live }
}

/** One local decision only. Errors and 'hold' both prohibit use. No mutation,
 * delivery, promotion, or cross-call replay protection is implied. */
export function prepareEvidenceChallenge(
  store: LocalEvidenceStore, input: EvidenceChallenge, current: () => ChallengeAccess | null,
) {
  const { c, live } = bindChallenge(store,input,current)
  const { material: m, receiverGroup, reviewers, verifier, prior, contextual } = c
  const tag = { scope: m.scopeDigest, item: m.capsule.digest, revision: m.claim.revisionDigest }
  const review = prepareExposureReview({ ...tag, receiver: receiverGroup, reviewers, exposure: 'before' })

  return (read: (provider: string) => ExposureReceipt, verify: (check: Digest) => ChallengeReceipt | null) => {
    const result = review({ ...tag, receiver: receiverGroup, prior, contextual }, () => {
      live()
      return tag
    }, read)
    const challenged = result.choice === 'prior'
    const finish = (action: 'retain' | 'revert' | 'hold', checks: 0 | 1) =>
      Object.freeze({ action, challenged, reads: result.reads, checks })
    if (!challenged) return finish('retain', 0)
    const check = witnessCheck(store, c, live())
    if (!check) {
      // The shared snapshot may have lost the material during witness preflight.
      live()
      return finish('retain', 0)
    }
    const raw = verify(check)
    const proof = raw === null ? null : receipt.parse(raw)
    if (witnessCheck(store, c, live()) !== check) return finish('hold', 1)
    if (!proof) return finish('retain', 1)
    const now = Date.now()
    if (proof.checkDigest !== check || proof.verifier !== verifier ||
        now < proof.validFromMs || now >= proof.expiresAtMs) return finish('hold', 1)
    return finish(resolveEvidenceAction(proof.prior, proof.contextual), 1)
  }
}

/** Decision table only. The caller must validate identity and evidence first. */
export function resolveEvidenceAction(a: ChallengeReceipt['prior'], b: ChallengeReceipt['contextual']) {
  const prior = verdict.parse(a), contextual = verdict.parse(b)
  if (contextual === 'refuted') return prior === 'supported' ? 'revert' : 'hold'
  if (contextual === 'supported' && prior === 'supported') return 'hold'
  return 'retain'
}

export interface ActionReview extends Omit<EvidenceChallenge, 'prior' | 'contextual'> {
  catalog: Digest
  state: Digest
  prior: AdviceCalls
  contextual: AdviceCalls
}

function actionChallenge(raw: ActionReview): EvidenceChallenge {
  const { catalog, state, prior, contextual, ...input } = raw
  const participants = [input.receiverGroup, ...input.reviewers]
  if (!input.reviewers.length || new Set(participants).size !== participants.length)
    throw new Error('Missing or duplicate participant')
  for (const participant of participants) id.parse(participant)
  return { ...input, prior: advicePlanDigest(catalog,state,prior),
    contextual: advicePlanDigest(catalog,state,contextual) }
}

export function actionReviewDigest(input: ActionReview): Digest {
  return evidenceChallengeDigest(actionChallenge(input))
}

/** Read-only audit of proposed advice. No execution, authorization or automatic
 * fallback. The host binds every proposer and upstream participant in reviewers,
 * supplies current state/catalog bindings and authenticates the receipt. */
export function prepareActionReview(
  store: LocalEvidenceStore, input: ActionReview, current: () => ChallengeAccess | null,
) {
  const proposal = structuredClone(input)
  const comparison = compareActionEffects(proposal.prior,proposal.contextual)
  const { c, live } = bindChallenge(store,actionChallenge(proposal),current)
  let closed = false
  return (verify: (check: Digest) => ChallengeReceipt | null) => {
    if (closed) throw new Error('Closed action review')
    closed = true
    const finish = (status: 'hold' | 'unchanged' | 'corroborated', checks: 0 | 1) =>
      Object.freeze({ status, comparison, checks })
    const grant = live()
    if (comparison === 'unknown') return finish('hold',0)
    if (comparison === 'same') return finish('unchanged',0)
    const check = witnessCheck(store,c,grant,true)
    if (!check) return finish('hold',0)
    const raw = verify(check)
    const proof = raw === null ? null : receipt.parse(raw)
    if (witnessCheck(store,c,live(),true) !== check) return finish('hold',1)
    const now = Date.now()
    if (!proof || proof.checkDigest !== check || proof.verifier !== c.verifier ||
        now < proof.validFromMs || now >= proof.expiresAtMs ||
        proof.prior !== 'refuted' || proof.contextual !== 'supported') return finish('hold',1)
    return finish('corroborated',1)
  }
}
