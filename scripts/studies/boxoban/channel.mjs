import assert from 'node:assert/strict'
import {
  bindLookupPlan, createContextPlan, LocalKnowledgeDirectory,
  prepareDirectoryEvidence, reserveTaskSubscription,
} from '../../../dist/client.js'
import { LocalEvidenceStore, material } from './material.mjs'

const { objects, revision } = material()
const budget = { maxBytes: 16384, estimatedMaxTokens: 4096 }

// One fresh, private simulator per task and arm. Do not use this fixture
// to issue permissions to a live host. Evidence stays inside the process.
export function openChannel(plan, capsule, opportunityId, arm, risk) {
  assert.equal(plan.revisionDigest, revision.digest)
  assert.equal(plan.claimId, revision.claims[0].claimId)
  assert.equal(typeof risk, 'boolean')
  const { design } = plan
  const { scopeDigest, receiverDigest, policyDigest } = design
  const store = new LocalEvidenceStore(':memory:')
  try {
    store.putBatch({ objects: objects.map(object => ({ object })) })
    store.recordExperienceReview({
      selector: revision.digest, state: 'approved_private', reviewerActorId: 'urn:aen:study59:local-simulation',
    })
    const scope = { scopeDigest, receiverDigest, policyDigest }
    const access = {
      ...scope, maxDepth: 'L2', roots: new Set([revision.digest]), readable: new Set(objects.map(o => o.digest)),
    }
    const authorizeEvidence = request => {
      if (request.claim.revisionDigest !== revision.digest || request.claim.claimId !== plan.claimId ||
          request.capsule.digest !== capsule.digest || request.plan.policyDigest !== policyDigest) return null
      return {
        ...access, ...budget, claimId: plan.claimId, planDigest: request.plan.digest,
        allowedSections: new Set(['card','evidence']), excerptDigests: new Set(), expiresAtMs: Date.parse(capsule.expiresAt),
      }
    }
    const { assignment, decisionDigest, offer } = reserveTaskSubscription(store, {
      design, opportunityId, arm, capsule, trigger: 'task_start', categories: ['experience'],
      localSufficient: !risk, ...budget,
    }, { directory: () => access, authorizeEvidence }, {
      ...scope, maxOffers: 1, windowMs: 60000, cooldownMs: 0,
    })
    assert.equal(assignment.subscription.status, arm === 'pull' ? 'control' : risk ? 'recommended' : 'local_sufficient')
    let consumed = false
    return {
      assignment, decisionDigest, offered: !!offer, close: () => store.close(),
      read() {
        assert.ok(!consumed, 'One read per isolated task')
        consumed = true
        if (offer) {
          const item = offer.readOnce()
          assert.ok(item, 'Subscription became unavailable')
          return { ...item, bytes: offer.bytes, request: null }
        }
        const [row] = new LocalKnowledgeDirectory(store).read(access, 'L1')
        assert.equal(row.ref.revisionDigest, revision.digest)
        const card = {
          ...row.experienceRef, title: revision.title, summary: revision.summary,
          intendedUseSummary: revision.intendedUses, outOfScopeSummary: revision.outOfScopeUses,
          knownFailureSummary: row.failureModes, safetyLabels: [], sourceSummary: 'Synthetic geometry verification',
          taskFamilies: row.families, scoreExplanation: ['Exact registered revision'],
          compatibility: 'compatible', maxEvidenceLevel: row.declaredLevel,
          availableSections: ['card', 'evidence'], estimatedSectionTokens: { card: 2048, evidence: 2048 },
        }
        const draft = createContextPlan(capsule, [card], { ...budget, policyDigest, purpose: 'verify', maxExperiences: 1 })
        const request = {
          kind: 'lookup_request', decisionDigest, requestId: '00000060' + opportunityId.slice(8),
          trigger: 'agent', receivedAt: new Date().toISOString(),
        }
        const bound = bindLookupPlan(design, assignment, request, draft)
        const input = { scopeDigest, receiverDigest, claim: row.ref, capsule, plan: bound }
        const preview = prepareDirectoryEvidence(store, input, () => authorizeEvidence(input))
        const content = preview?.read()
        assert.ok(content, 'Demand lookup became unavailable')
        return { plan: bound, content, bytes: preview.bytes, request }
      },
    }
  } catch (error) {
    store.close()
    throw error
  }
}
