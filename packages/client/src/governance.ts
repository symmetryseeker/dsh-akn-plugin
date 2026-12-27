/** Client-side controls for an already authorized, authenticated partition.
 * Compare the actual payload to a separately retained witness view. Callers
 * verify issuer identities, upstream independence and timestamps before use. */
export interface RevisionView {
  scope: string
  subject: string
  revision: number
  digest: string
  content: string
}
export interface GovernanceReceipt extends RevisionView {
  witness: string
  upstream: string
  withdrawn: boolean
  validUntil: number
}
export function checkRevision(
  proposed: RevisionView, receipts: readonly GovernanceReceipt[], now: number, quorum = 2,
) {
  if (!Number.isSafeInteger(now) || now < 0 || !Number.isSafeInteger(quorum) || quorum < 1)
    throw new Error('Invalid receipt policy')
  if (!proposed.scope || !proposed.subject || !proposed.content || !proposed.digest ||
      !Number.isSafeInteger(proposed.revision) || proposed.revision < 1) return 'missing'
  const origins = new Map<string, string>()
  for (const r of receipts) {
    if (r.scope !== proposed.scope || r.subject !== proposed.subject) continue
    if (r.revision > proposed.revision) return 'stale'
    if (r.revision !== proposed.revision) continue
    if (r.withdrawn !== false) return 'withdrawn'
    if (!Number.isSafeInteger(r.validUntil) || r.validUntil <= now) continue
    if (r.digest !== proposed.digest || r.content !== proposed.content) return 'conflict'
    if (!r.witness || !r.upstream) continue
    if (origins.has(r.witness) && origins.get(r.witness) !== r.upstream) return 'conflict'
    origins.set(r.witness, r.upstream)
  }
  return new Set(origins.values()).size >= quorum ? 'matched' : 'missing'
}

export type Admission = 'eligible' | 'shadow' | 'rollback'

/** A single-process risk ledger. All children share the same loss budget.
 * Revision keys are immutable, partition-qualified identifiers. A new key
 * needs a new independent evaluation. No automatic promotion from one trial. */
export class RevisionBudget {
  private remaining: number
  private parents = new Map<string, Set<string>>()
  private open = new Set<string>()
  private frozen = new Set<string>()
  private pending = new Map<string, {key:string, maximum:number}>()
  private used = new Set<string>()

  constructor(capacity: number) {
    if (!Number.isSafeInteger(capacity) || capacity < 0) throw new Error('Invalid risk budget')
    this.remaining = capacity
  }

  get available() { return this.remaining }

  register(key:string, parents:readonly string[] = []) {
    if (!key || this.parents.has(key) || this.frozen.has(key) ||
        parents.some(p => !this.parents.has(p) || this.frozen.has(p))) throw new Error('Invalid lineage')
    this.parents.set(key,new Set(parents))
  }

  review(key: string, result: ReturnType<typeof checkRevision>, admission: Admission) {
    if (!this.parents.has(key)) throw new Error('Unknown revision')
    if (result === 'withdrawn' || result === 'conflict' || result === 'stale' || admission === 'rollback') {
      this.revoke(key)
    } else if (result === 'matched' && admission === 'eligible' && !this.frozen.has(key)) {
      this.open.add(key)
    } else {
      this.open.delete(key)
    }
  }

  canUse(key: string): boolean {
    if (!this.open.has(key) || this.frozen.has(key)) return false
    const seen = new Set([key])
    for (const k of seen) {
      if (!this.open.has(k) || this.frozen.has(k)) return false
      for (const p of this.parents.get(k) ?? []) seen.add(p)
    }
    return true
  }

  reserve(id:string,key:string,maximum:number) {
    if (!id || this.used.has(id) || !Number.isSafeInteger(maximum) || maximum <= 0)
      throw new Error('Invalid exposure')
    if (!this.canUse(key) || maximum > this.remaining) return false
    this.remaining -= maximum
    this.used.add(id)
    this.pending.set(id,{key,maximum})
    return true
  }

  settle(id:string, loss:number, failed:boolean) {
    const reservation = this.pending.get(id)
    if (!reservation || !Number.isSafeInteger(loss) || loss < 0 || loss > reservation.maximum ||
        typeof failed !== 'boolean') throw new Error('Invalid settlement')
    this.pending.delete(id)
    this.remaining += reservation.maximum - loss
    if (failed) this.revoke(reservation.key)
  }

  revoke(key:string) {
    if (!key) throw new Error('Missing revision')
    const affected = new Set([key])
    // Registration order is topological because parents must already exist.
    for (const [child, parents] of this.parents) {
      if ([...parents].some(p => affected.has(p))) affected.add(child)
    }
    for (const k of affected) {
      this.open.delete(k)
      this.frozen.add(k)
    }
    return [...affected]
  }
}
