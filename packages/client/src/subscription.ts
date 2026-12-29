import { z } from 'zod'
import { canonicalJson, sha256, validateProtocolObject, type Digest, type TaskCapsule,
  type ExperienceContextPlan, type TraceEvidenceBundle } from '@aen/protocol'
import type { LocalEvidenceStore } from '@aen/local-store'
import { recommendationDecisionDigest, subscriptionInput, type RecommendationWindow } from './attribution.js'
import { resolveRoots, type DirectoryAccess } from './directory.js'
import { preflightEvidence, type EvidenceAccess, type EvidenceRequest } from './directory-evidence.js'
import { bindRecommendationPlan } from './lifecycle.js'
import { finishContextPlan } from './plan.js'

type Assignment = RecommendationWindow['assignments'][number]
type Status = NonNullable<Assignment['subscription']>['status']
type Candidate = Assignment['candidates'][number]
type Snapshot = ReturnType<LocalEvidenceStore['directorySnapshot']>

const settings = subscriptionInput.extend({
  categories: z.array(z.enum(['knowledge', 'experience', 'judgment', 'counterexample', 'constraint']))
    .min(1).max(5).refine(list => new Set(list).size === list.length),
  localSufficient: z.boolean(),
  remainingOffers: z.int().nonnegative(),
  maxBytes: z.int().nonnegative(),
  estimatedMaxTokens: z.int().nonnegative(),
  recentSourceKeys: z.array(z.string().regex(/^sha256:[0-9a-f]{64}$/)),
})

export type TaskSubscription = z.input<typeof settings> & {
  opportunityId: string
  capsule: TaskCapsule
}

export interface SubscriptionHost {
  signal?: AbortSignal
  directory(): DirectoryAccess | null
  /** The host must independently approve the exact bound plan at each read. */
  authorizeEvidence(request: EvidenceRequest): EvidenceAccess | null
}

export type LimitedTaskSubscription = Omit<TaskSubscription, 'remainingOffers' | 'recentSourceKeys'>
const limits = z.strictObject({
  scopeDigest: z.string(), receiverDigest: z.string(), policyDigest: z.string(),
  maxOffers: z.int().nonnegative(), windowMs: z.int().positive(), cooldownMs: z.int().nonnegative(),
})
export type SubscriptionLimits = z.input<typeof limits>

// Use only declared ancestry within the authorized snapshot. Multiple traces
// from the same session cannot occupy separate slots. No independence claim.
function sourceKeys(snapshot: Snapshot, root: Digest, design: TaskSubscription['design']) {
  const pending = [root]
  const visited = new Set<Digest>()
  const keys = new Set<string>()
  while (pending.length) {
    const digest = pending.pop()!
    if (visited.has(digest)) continue
    visited.add(digest)
    const node = snapshot.objects.get(digest)!
    if (node.ref.objectType === 'trace_evidence') {
      const trace = node.object as unknown as TraceEvidenceBundle
      keys.add(trace.source.sessionDigest)
    } else if (node.ref.objectType === 'experience_revision' || node.ref.objectType === 'observation')
      keys.add(digest)
    for (const dependency of node.dependencies) pending.push(dependency.digest)
  }
  return [...keys].map(key => sha256(canonicalJson([design.scopeDigest, design.receiverDigest, key]))).sort()
}

/** One local decision for an externally assigned opportunity. Never pushes,
 * consumes quota, labels a task as delivered, or supplies independent grades. */
export function decideTaskSubscription(store: LocalEvidenceStore, input: TaskSubscription, host: SubscriptionHost) {
  return decideLocal(store, input, host)
}

function decideLocal(store: LocalEvidenceStore, input: TaskSubscription, host: SubscriptionHost, quota?: SubscriptionLimits) {
  const { opportunityId, capsule, ...configuration } = structuredClone(input)
  const { design, arm, ...config } = settings.parse(configuration)
  config.recentSourceKeys = [...new Set(config.recentSourceKeys)].sort()
  if (!z.uuid().safeParse(opportunityId).success || opportunityId !== opportunityId.toLowerCase() ||
      capsule.objectType !== 'task_capsule' || !validateProtocolObject(capsule).ok)
    throw new Error('Invalid subscription identity or capsule')
  const assignedAt = new Date().toISOString()
  const expires = Date.parse(capsule.expiresAt)
  const candidates: Candidate[] = []
  const sourceGroups: string[][] = []
  function decide(status: Status, selected: Candidate | null = null) {
    const settingsDigest = sha256(canonicalJson(quota ? { ...config, quota } : config))
    const assignment: Assignment = {
      opportunityId, arm, capsuleDigest: capsule.digest, assignedAt, candidates, selected,
      reason: status === 'control' ? 'control' : status === 'no_match' ? 'no_match' : selected ? 'recommended' : 'withheld',
      subscription: { trigger: config.trigger, status, settingsDigest, sourceGroups },
    }
    const decisionDigest = recommendationDecisionDigest(design, assignment)
    return { assignment, decisionDigest }
  }
  function silent(status: Status) { return { ...decide(status), offer: null } }
  function inactive() {
    if (host.signal?.aborted) return 'cancelled'
    if (!Number.isFinite(expires) || Date.now() >= expires) return 'expired'
  }
  function currentDirectory() {
    const d = host.directory()
    return d && d.scopeDigest === design.scopeDigest && d.receiverDigest === design.receiverDigest &&
      d.policyDigest === design.policyDigest && (d.maxDepth === 'L1' || d.maxDepth === 'L2') ? d : null
  }

  if (arm === 'pull') return silent('control')
  const stopped = inactive()
  if (stopped) return silent(stopped)
  if (config.localSufficient) return silent('local_sufficient')
  if (quota && config.maxBytes && config.estimatedMaxTokens) {
    const { policyDigest, ...group } = quota
    Object.assign(config, store.subscriptionCapacity({ ...group, opportunityId }))
  }
  if (!config.remainingOffers) return silent('quota')
  if (!config.maxBytes || !config.estimatedMaxTokens) return silent('budget')
  const access = currentDirectory()
  const interrupted = inactive()
  if (interrupted) return silent(interrupted)
  if (!access) return silent('unavailable')
  const snapshot = store.directorySnapshot(access.roots, access.readable)
  const ordered = resolveRoots(snapshot, access).flatMap(item => {
    const { revision } = item
    const sources = sourceKeys(snapshot, revision.digest, design)
    return item.claims.flatMap((claim, index) => {
      const priority = config.categories.indexOf(claim.category)
      const scope = revision.claims[index]!.scope
      if (priority < 0 || !capsule.taxonomy.some(f =>
          scope.taskFamilies.includes(f) && revision.applicability.taskFamilies.includes(f))) return []
      return [{ item, ref: claim.ref, sources, priority, key: canonicalJson(claim.ref) }]
    })
  }).sort((a, b) => a.priority - b.priority || a.sources.length - b.sources.length ||
    (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
  if (!ordered.length) return silent('no_match')
  const seen = new Set<string>()
  const recent = new Set(config.recentSourceKeys)
  let first: typeof ordered[number] | undefined
  for (const row of ordered) {
    if (row.item.hasConflict || row.sources.some(key => seen.has(key))) continue
    candidates.push(row.ref)
    sourceGroups.push(row.sources)
    for (const key of row.sources) seen.add(key)
    if (!first && !row.sources.some(key => recent.has(key))) first = row
  }
  if (!first) return silent(candidates.length ? 'cooldown' : 'conflict')

  // One preflight per opportunity. The verification plan reserves the entire
  // per-task ceiling. The actual serialized payload must fit without trimming.
  const { ref, item: { revision, hasCounterexample } } = first
  const decision = decide('recommended', ref)
  const selection: ExperienceContextPlan['selections'][number] = {
    experienceRef: { experienceId: revision.experienceId, revision: revision.revision, digest: revision.digest },
    sections: ['card'], maxEstimatedTokens: config.estimatedMaxTokens, requiredNegativeCase: hasCounterexample,
    reasonCodes: ['VERIFICATION_ONLY', 'TASK_SUBSCRIPTION'], fetchMode: 'just_in_time',
  }
  if (hasCounterexample) selection.sections.push('cases')
  if (revision.recipe) selection.sections.push('recipe')
  selection.sections.push('evidence')
  const draft = finishContextPlan(capsule, [selection], config, 1, 'custom', 'verify', access.policyDigest)
  const plan = bindRecommendationPlan(design, decision.assignment, draft)
  const request: EvidenceRequest = {
    scopeDigest: access.scopeDigest, receiverDigest: access.receiverDigest, claim: ref, capsule, plan,
  }
  const frozen = structuredClone(request)
  const preview = preflightEvidence(store, frozen, () => {
    if (inactive()) return null
    const directory = currentDirectory()
    if (inactive() || !directory || directory.maxDepth !== 'L2' || !directory.roots.has(frozen.claim.revisionDigest)) return null
    const grant = host.authorizeEvidence(structuredClone(frozen))
    if (!grant || inactive()) return null
    const readable = new Set([...grant.readable].filter(d => directory.readable.has(d)))
    return { ...grant, readable }
  })
  if (!preview) return silent(inactive() ?? 'unavailable')
  if (preview === 'budget') return silent('budget')
  return { ...decision, offer: { plan, preview } }
}

/** Opt-in, local-only. The trusted host supplies limits for this receiver.
 * An offer is a reservation. Only an audited delivery consumes the rolling allowance. */
export function reserveTaskSubscription(
  store: LocalEvidenceStore, request: LimitedTaskSubscription, host: SubscriptionHost, grant: SubscriptionLimits,
) {
  const input = structuredClone(request)
  const { design, opportunityId, capsule } = input
  const quota = limits.parse(grant)
  const { policyDigest, ...group } = quota
  if (group.scopeDigest !== design.scopeDigest || group.receiverDigest !== design.receiverDigest ||
      policyDigest !== design.policyDigest) throw new Error('Subscription quota unavailable')
  const key = { ...group, opportunityId }
  const expiresAtMs = Date.parse(capsule.expiresAt)
  const { assignment, decisionDigest, offer } = decideLocal(store, {
    ...input, remainingOffers: quota.maxOffers, recentSourceKeys: [],
  }, host, quota)
  if (!offer) return { assignment, decisionDigest, offer: null }
  const sub = assignment.subscription!
  const selected = assignment.selected!
  const index = assignment.candidates.findIndex(c =>
    c.revisionDigest === selected.revisionDigest && c.claimId === selected.claimId)
  const status = store.reserveSubscription(key, {
    decisionDigest, planDigest: offer.plan.digest, sourceKeys: sub.sourceGroups[index]!, expiresAtMs,
  })
  // A second writer may have won during the host callbacks. Never offer
  // its contested slot or silently retry with another candidate.
  if (status !== 'reserved') {
    const withheld: Assignment = {
      ...assignment, reason: 'withheld', selected: null,
      subscription: { ...sub, status: status === 'expired' ? status : `${status}_race` },
    }
    return { assignment: withheld, decisionDigest: recommendationDecisionDigest(design, withheld), offer: null }
  }
  const { contentDigest, bytes, estimatedTokens } = offer.preview
  let taken = false
  return {
    assignment, decisionDigest,
    offer: {
      contentDigest, bytes, estimatedTokens, planDigest: offer.plan.digest,
      readOnce() {
        if (taken) return null
        const content = offer.preview.read()
        if (!content || !store.takeSubscription(key, decisionDigest)) return null
        taken = true
        return { plan: offer.plan, content }
      },
    },
  }
}
