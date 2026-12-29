import type { Digest } from '@aen/protocol'
import type { LocalEvidenceStore } from '@aen/local-store'
import { recommendationDecisionDigest, type RecommendationWindow } from './attribution.js'
import { resolveRoots, type DirectoryAccess } from './directory.js'

export type SubscriptionReview = Pick<RecommendationWindow, 'design' | 'assignments'> & {
  /** Previously returned notice digests handled by this receiver. */
  acknowledge?: readonly string[]
}

export interface SubscriptionReviewAccess {
  scopeDigest: string
  receiverDigest: string
  /** Current control permission for known decisions, separate from content access. */
  reviewable: ReadonlySet<string>
  /** Complete current authority for this review. Explicit null means no content rights. */
  directory: DirectoryAccess | null
}

function unavailable(): never { throw new Error('Subscription review unavailable') }

/** Local reconciliation, not a read grant or proof of delivery. A caller
 * must quarantine prior copies if review fails, even on reconnect. */
export function reviewTaskSubscriptions(
  store: LocalEvidenceStore, request: SubscriptionReview, access: SubscriptionReviewAccess,
) {
  const { design, assignments, acknowledge = [] } = structuredClone(request)
  const { scopeDigest, receiverDigest, policyDigest } = design
  const { directory } = access
  if (scopeDigest !== access.scopeDigest || receiverDigest !== access.receiverDigest ||
      directory === undefined || (directory && (directory.scopeDigest !== scopeDigest ||
        directory.receiverDigest !== receiverDigest))) unavailable()
  const ids = new Set<string>()
  const targets: { decisionDigest: Digest; revisionDigest: Digest }[] = []
  for (const row of assignments) {
    const decisionDigest = recommendationDecisionDigest(design, row)
    if (ids.has(row.opportunityId)) unavailable()
    ids.add(row.opportunityId)
    if (!row.selected) continue
    if (row.subscription?.status !== 'recommended' || !access.reviewable.has(decisionDigest)) unavailable()
    targets.push({ decisionDigest, revisionDigest: row.selected.revisionDigest as Digest })
  }
  const current = directory && directory.maxDepth === 'L2' && directory.policyDigest === policyDigest
    ? { ...directory, roots: new Set(directory.roots), readable: new Set(directory.readable) } : null
  return store.reconcileSubscriptionStops(
    { scopeDigest, receiverDigest, targets, acknowledgements: acknowledge },
    current?.roots ?? new Set(), current?.readable ?? new Set(), snapshot => {
      const valid = new Set<Digest>()
      if (current) {
        for (const item of resolveRoots(snapshot, current))
          if (!item.hasConflict) valid.add(item.revision.digest)
      }
      return valid
    },
  )
}
