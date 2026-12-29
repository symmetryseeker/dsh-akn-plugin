import type { LocalEvidenceStore } from '@aen/local-store'
import { canonicalJson, sha256, type Digest, type ExperienceRevision } from '@aen/protocol'
import { projectKnowledgeClaim } from './knowledge.js'

export interface DirectoryAccess {
  scopeDigest: Digest
  receiverDigest: Digest
  policyDigest: Digest
  maxDepth: 'L0' | 'L1' | 'L2'
  /** Revisions nominated for listing, not every readable ancestor. */
  roots: ReadonlySet<Digest>
  /** Current host grants, including permission to use each source for this purpose. */
  readable: ReadonlySet<Digest>
}

type Snapshot = ReturnType<LocalEvidenceStore['directorySnapshot']>
type Claim = NonNullable<ReturnType<typeof projectKnowledgeClaim>>
interface Item { revision: ExperienceRevision; claims: Claim[]; hasCounterexample: boolean; hasConflict: boolean }

// Resolve leaves first. A missing or mismatched edge cannot be discharged.
// Cyclic and unresolved components never enter the ready set. No depth cutoff.
export function resolveRoots(snapshot: Snapshot, access: DirectoryAccess) {
  const { objects, now } = snapshot
  const children = new Map<Digest, Digest[]>()
  const remaining = new Map<Digest, number>()
  const ready: Digest[] = []
  const items = new Map<Digest, Item>()
  const counterexamples = new Set<Digest>()
  const conflicts = new Set<Digest>()
  for (const [digest, node] of objects) {
    if (node.ref.objectType === 'experience_revision') {
      const revision = node.object as unknown as ExperienceRevision
      const claims = revision.claims.map(c => projectKnowledgeClaim(revision, c.claimId, access.readable, now))
      // The revision title, summary and dependency edges can span several claims.
      if (!claims.every((c): c is Claim => c !== null)) continue
      if (revision.kind === 'negative_result' || revision.cases?.length) counterexamples.add(digest)
      if (claims.some(c => c.contradicting.length) ||
          revision.relations.some(r => r.type === 'contradicts' || r.type === 'incompatible_with'))
        conflicts.add(digest)
      if (access.roots.has(digest)) items.set(digest, { revision, claims, hasCounterexample: false, hasConflict: false })
    }
    const parents = new Set<Digest>()
    let valid = true
    for (const edge of node.dependencies) {
      const actual = objects.get(edge.digest)?.ref
      if (!actual || actual.objectType !== edge.objectType ||
          (edge.refId !== undefined && actual.refId !== edge.refId) ||
          (edge.revision !== undefined && actual.revision !== edge.revision)) {
        valid = false
        break
      }
      parents.add(edge.digest)
    }
    if (!valid) continue
    remaining.set(digest, parents.size)
    if (!parents.size) ready.push(digest)
    for (const parent of parents) {
      const list = children.get(parent) ?? []
      list.push(digest)
      children.set(parent, list)
    }
  }
  const visible: Digest[] = []
  while (ready.length) {
    const digest = ready.pop()!
    const item = items.get(digest)
    if (item) {
      item.hasCounterexample = counterexamples.has(digest)
      item.hasConflict = conflicts.has(digest)
      visible.push(digest)
    }
    for (const child of children.get(digest) ?? []) {
      // Propagate warnings, never an unlisted parent's prose or identity.
      if (counterexamples.has(digest)) counterexamples.add(child)
      if (conflicts.has(digest)) conflicts.add(child)
      const count = remaining.get(child)! - 1
      remaining.set(child, count)
      if (count === 0) ready.push(child)
    }
  }
  return visible.sort().map(digest => items.get(digest)!)
}

function render(items: Item[], maxDepth: DirectoryAccess['maxDepth']) {
  const groups = new Map<string, {
    claims: number; categories: Set<Claim['category']>; exclusions: Set<string>
    hasCounterexample: boolean; hasConflict: boolean
  }>()
  const overview = items.flatMap(({ revision, claims, hasCounterexample, hasConflict }) => claims.flatMap((claim, index) => {
    const source = revision.claims[index]!
    const families = [...new Set(source.scope.taskFamilies.filter(f => revision.applicability.taskFamilies.includes(f)))]
    const exclusions = [
      ...revision.outOfScopeUses, ...(revision.applicability.excludedConditions ?? []),
      ...(source.scope.excludedConditions ?? []), ...(revision.recipe?.stopConditions ?? []),
    ]
    for (const family of families) {
      const group = groups.get(family) ?? {
        claims: 0, categories: new Set<Claim['category']>(), exclusions: new Set<string>(),
        hasCounterexample: false, hasConflict: false,
      }
      group.claims++
      group.categories.add(claim.category)
      for (const x of exclusions) group.exclusions.add(x)
      group.hasCounterexample ||= hasCounterexample
      group.hasConflict ||= hasConflict
      groups.set(family, group)
    }
    if (!families.length || maxDepth === 'L0') return []
    return [{
      ...claim, families, exclusions, hasCounterexample, hasConflict,
      experienceRef: { experienceId: revision.experienceId, revision: revision.revision, digest: revision.digest },
      statement: source.statement, assumptions: source.assumptions,
      falsificationConditions: source.falsificationConditions, failureModes: revision.knownFailureModes,
      counterexamples: (revision.cases ?? []).map(pair => pair.negative.outcomeSummary),
    }]
  }))
  const summary = [...groups.keys()].sort().map(family => {
    const group = groups.get(family)!
    return {
      family, claims: group.claims, categories: [...group.categories].sort(),
      exclusions: [...group.exclusions].sort(),
      hasCounterexample: group.hasCounterexample, hasConflict: group.hasConflict,
    }
  })
  return { L0: summary, L1: overview }
}

/** Receiver-local discovery metadata. Revalidate the whole dependency graph
 * before reusing any rendering. Never authorize a later fetch from a view. */
export class LocalKnowledgeDirectory {
  readonly #store: LocalEvidenceStore
  #last?: { key: Digest; view: ReturnType<typeof render> }

  constructor(store: LocalEvidenceStore) { this.#store = store }

  read<L extends 'L0' | 'L1'>(access: DirectoryAccess, level: L): ReturnType<typeof render>[L] {
    const { scopeDigest, receiverDigest, policyDigest, roots, readable, maxDepth } = access
    if ((level !== 'L0' && level !== 'L1') || !['L0', 'L1', 'L2'].includes(maxDepth) ||
        (level === 'L1' && maxDepth === 'L0') || ![scopeDigest, receiverDigest, policyDigest]
      .every(d => typeof d === 'string' && /^sha256:[0-9a-f]{64}$/.test(d))) throw new Error('Invalid directory request')
    const items = resolveRoots(this.#store.directorySnapshot(roots, readable), access)
    const key = sha256(canonicalJson([scopeDigest, receiverDigest, policyDigest, maxDepth, items.map(i => i.revision.digest)]))
    if (this.#last?.key !== key) this.#last = { key, view: render(items, maxDepth) }
    return structuredClone(this.#last.view[level])
  }
}
