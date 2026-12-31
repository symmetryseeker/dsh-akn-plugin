import { canonicalJson, validateProtocolObject, type Digest, type TaskCapsule } from '@aen/protocol'
import type { LocalEvidenceStore } from '@aen/local-store'
import { resolveRoots, type DirectoryAccess } from './directory.js'
import { assessPairedRoute, type PairedRouteAccess, type PairedRouteReview } from './paired-route.js'
import type { TaskSubscription } from './subscription.js'

/** Queue metadata captured when an offline retest was proposed. */
export type PairedRetest = PairedRouteReview & { capsuleDigest: string; generation: number }

/** Supplied independently by the local host at review time. Increment generation
 * on every task switch, including a return to the same capsule. Never reuse it. */
export interface PairedRetestAccess extends PairedRouteAccess {
  registeredDigest: string
  evidenceDigest: string
  design: TaskSubscription['design']
  trigger: TaskSubscription['trigger']
  capsule: TaskCapsule
  generation: number
  localSufficient: boolean
  maxAssignmentAgeMs: number
  directory: DirectoryAccess | null
}

type Advice = ReturnType<typeof assessPairedRoute>['advice']

/** One point-in-time priority for an independent local retest. No ticket, read
 * grant or dispatch. A historic report must never be consumed directly. */
export function reviewPairedRetest(store: LocalEvidenceStore, request: PairedRetest, host: PairedRetestAccess): Advice {
  if (host.safety === 'suspended') return 'pause'
  if (host.safety !== 'clear' || host.localSufficient !== false) return 'hold'
  try {
    const { plan, windows, asOf, generation, capsuleDigest } = request
    const { capsule, directory, maxAssignmentAgeMs } = host
    const revision = plan.revisionDigest as Digest
    if (!Number.isSafeInteger(generation) || generation < 0 || generation !== host.generation ||
        !Number.isSafeInteger(maxAssignmentAgeMs) || maxAssignmentAgeMs < 1 ||
        request.registeredDigest !== host.registeredDigest ||
        canonicalJson(plan.design) !== canonicalJson(host.design) ||
        host.environmentDigest !== plan.environmentDigest || host.retrievalDigest !== plan.retrievalDigest ||
        capsule.objectType !== 'task_capsule' || !validateProtocolObject(capsule).ok ||
        capsule.digest !== capsuleDigest || !host.readable.has(capsule.digest) ||
        !directory || directory.maxDepth !== 'L2' || !directory.roots.has(revision) ||
        directory.policyDigest !== plan.design.policyDigest || directory.scopeDigest !== host.scopeDigest ||
        directory.receiverDigest !== host.receiverDigest) return 'revalidate'

    // A new seal (even one containing only a late acknowledgement) cannot
    // renew the underlying observations. Age every assignment, including silence.
    const cutoff = Date.parse(asOf)
    let deadline = Math.min(Date.parse(plan.expiresAt), Date.parse(capsule.expiresAt))
    for (const window of windows) {
      for (const row of window.assignments) {
        if (row.subscription?.trigger !== host.trigger) return 'revalidate'
        deadline = Math.min(deadline, Date.parse(row.assignedAt) + maxAssignmentAgeMs)
      }
    }
    const fresh = (now: number) => cutoff <= now && now < deadline
    if (!fresh(Date.now())) return 'revalidate'

    const advice = store.inspectCurrentRecommendations<Advice>(reader => {
      if (reader.deleted(capsule.digest)) return 'revalidate'
      const report = assessPairedRoute(reader, request, host)
      if (report.advice === 'pause') return 'pause'
      if (report.evidenceDigest !== host.evidenceDigest) return 'revalidate'
      if (report.advice !== 'prioritize_retest') return report.advice

      // Read only the nominated revision and its dependencies, at the end of
      // replay so that directory expiry is checked against the current clock.
      const roots = new Set([revision])
      const snapshot = reader.directorySnapshot(roots, directory.readable)
      const [item] = resolveRoots(snapshot, { ...directory, roots })
      if (!item || item.hasConflict) return 'revalidate'
      const claim = item.revision.claims.find(c => c.claimId === plan.claimId)
      if (!claim || !capsule.taxonomy.some(f => claim.scope.taskFamilies.includes(f) &&
          item.revision.applicability.taskFamilies.includes(f))) return 'revalidate'
      return 'prioritize_retest'
    })
    return advice === 'prioritize_retest' && !fresh(Date.now()) ? 'revalidate' : advice
  } catch {
    // Do not expose which checkpoint, permission or dependency was missing.
    return 'revalidate'
  }
}
