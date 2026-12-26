/** Experimental, one authorized task partition per call. The caller binds peer,
 * upstream and revision IDs to authenticated records, and checks their expiry.
 * These pure functions neither grant access nor execute a remote instruction.
 */
export interface PeerPrediction {
  peer: string
  scope: string
  task: string
  subject: string
}

export interface RemoteFact {
  scope: string
  subject: string
  value: string
  peer: string
  upstream: string
  evidence: string
  verified: boolean
  withdrawn: boolean
}

/** Accept only votes matching the receiver's own prediction. Equivocation
 * disqualifies a peer. A repeated message cannot change the vote count. */
export function supportsLookup(
  own: PeerPrediction,
  votes: readonly PeerPrediction[],
  minPeers: number,
): boolean {
  if (!Number.isSafeInteger(minPeers) || minPeers < 0) throw new Error('Invalid peer threshold')
  if (!own.peer || !own.subject || !own.scope || !own.task) return false
  const choices = new Map<string, Set<string>>()
  for (const vote of votes) {
    if (!vote.peer || vote.peer === own.peer || vote.scope !== own.scope || vote.task !== own.task) continue
    const seen = choices.get(vote.peer) ?? new Set<string>()
    seen.add(vote.subject)
    choices.set(vote.peer, seen)
  }
  return [...choices.values()].filter(s => s.size === 1 && s.has(own.subject)).length >= minPeers
}

/** A missing fact requires two different peers, evidence IDs and upstream
 * groups. One current verified disagreement blocks adoption. Never use this
 * result to replace an authoritative local fact. */
export function resolveMissingFact(scope: string, subject: string, inbox: readonly RemoteFact[]) {
  if (!scope || !subject) throw new Error('Missing scope or subject')
  const records = inbox.filter(x => x.scope === scope && x.subject === subject)
  const revoked = new Set(records.filter(x => x.withdrawn === true).map(x => x.evidence))
  const candidates = records.filter(x => x.verified === true && x.withdrawn === false
    && x.evidence && x.peer && x.value && x.upstream && !revoked.has(x.evidence))
  if (new Set(candidates.map(x => x.value)).size > 1) {
    return { decision: 'defer', reason: 'conflict' } as const
  }
  const byId = new Map<string, RemoteFact>()
  for (const x of candidates) {
    const prev = byId.get(x.evidence)
    if (prev && (prev.upstream !== x.upstream || prev.peer !== x.peer)) {
      return { decision: 'defer', reason: 'ambiguous' } as const
    }
    byId.set(x.evidence, x)
  }
  const ordered = [...byId.values()].sort((a, b) => a.evidence.localeCompare(b.evidence))
  for (const x of ordered) {
    const y = ordered.find(t => t.peer !== x.peer && t.upstream !== x.upstream)
    if (y) return { decision: 'use', value: x.value, evidence: [x.evidence, y.evidence] } as const
  }
  return { decision: 'defer', reason: 'insufficient' } as const
}

/** Group eligible misses once per adjacent peer. An absent catalog means
 * probe all authorized neighbors. A supplied catalog is a routing hint only. */
export function planDemand(
  local: ReadonlySet<string>,
  eligible: readonly string[],
  neighbors: readonly string[],
  catalog?: ReadonlyMap<string, readonly string[]>,
) {
  const missing = [...new Set(eligible)].filter(x => x && !local.has(x)).sort()
  return [...new Set(neighbors)].filter(Boolean).sort().flatMap(peer => {
    const offered = catalog?.get(peer)
    const subjects = catalog ? missing.filter(x => offered?.includes(x)) : missing
    return subjects.length ? [{ peer, subjects }] : []
  })
}

/** Opt-in only for scopes with a declared one-to-one mapping. Suppress both
 * sides of a remote collision, protect local values and never infer missing
 * assignments by elimination. */
export function filterUniqueAssignments(
  local: ReadonlyMap<string, string>,
  candidates: ReadonlyMap<string, string>,
) {
  const used = new Set(local.values())
  const accepted = new Map<string, string>()
  if (used.size !== local.size) return accepted
  const counts = new Map<string, number>()
  for (const [key, value] of candidates) {
    if (key && value && !local.has(key)) counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  for (const [key, value] of candidates) {
    if (key && value && !local.has(key) && !used.has(value) && counts.get(value) === 1) {
      accepted.set(key, value)
    }
  }
  return accepted
}

/** Compare the other replica's advertised values to the resident receipt.
 * The replica roster and scope must be validated by the caller. Missing and
 * inconsistent copies both block the key. A warning never supplies a value. */
export function disputedReplicaKeys(
  resident: ReadonlyMap<string, string>,
  expected: readonly string[],
  advertised: ReadonlyMap<string, string>,
) {
  return [...new Set(expected)].filter(key =>
    !resident.get(key) || resident.get(key) !== advertised.get(key)).sort()
}
