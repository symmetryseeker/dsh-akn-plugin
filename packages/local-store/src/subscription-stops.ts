import type { DatabaseSync } from 'node:sqlite'
import { canonicalJson, sha256, type Digest } from '@aen/protocol'

export interface SubscriptionStopRequest {
  scopeDigest: string
  receiverDigest: string
  targets: readonly { decisionDigest: Digest; revisionDigest: Digest }[]
  acknowledgements: readonly string[]
}

type Phase = 'taken' | 'delivered'
function unavailable(): never { throw new Error('Subscription review unavailable') }

function notice(decision: Digest, phase: Phase) {
  return sha256(canonicalJson(['aen.local.subscription-stop.v1', decision, phase]))
}

// Journal settlements and this review use the same writer lock. No separate
// queue of bodies, session identifiers, revocation reasons or ACLs is kept.
export function reconcileStops(
  db: DatabaseSync, request: SubscriptionStopRequest,
  eligible: (roots: ReadonlySet<Digest>) => ReadonlySet<Digest>,
) {
  const { targets, acknowledgements, scopeDigest, receiverDigest } = request
  const pending: { decisionDigest: Digest; noticeDigest: Digest }[] = []
  const suspended: Digest[] = []
  const ack = new Set(acknowledgements)
  if (ack.size !== acknowledgements.length || new Set(targets.map(t => t.decisionDigest)).size !== targets.length)
    unavailable()
  if (!targets.length) {
    if (ack.size) unavailable()
    return { suspended, pending }
  }

  // Additive upgrade for stores with existing reservations. Ordinary stores
  // never run this migration. An absent ledger cannot show a clean review.
  const columns = db.prepare("PRAGMA table_info('local_subscription_holds_v1')").all()
  if (!columns.length) unavailable()
  if (!columns.some(c => c.name === 'suspension')) db.exec(`ALTER TABLE local_subscription_holds_v1
    ADD COLUMN suspension TEXT CHECK(suspension IN ('taken','taken_ack','delivered','delivered_ack'))`)
  const bucket = sha256(canonicalJson([scopeDigest, receiverDigest]))
  const get = db.prepare('SELECT state, suspension FROM local_subscription_holds_v1 WHERE bucket = ? AND decision = ?')
  const set = db.prepare('UPDATE local_subscription_holds_v1 SET suspension = ? WHERE bucket = ? AND decision = ?')
  const roots = new Set<Digest>()
  const rows = targets.map(({ decisionDigest, revisionDigest }) => {
    const row = get.get(bucket, decisionDigest)
    if (!row) unavailable()
    const { suspension, state } = row
    if (!suspension && (state === 'taken' || state === 'delivered')) roots.add(revisionDigest)
    return { decisionDigest, revisionDigest, state, suspension }
  })
  const valid = roots.size ? eligible(roots) : new Set<Digest>()
  for (const { decisionDigest, revisionDigest, state, suspension } of rows) {
    let phase: Phase | undefined
    let acknowledged = false
    if (suspension !== null) {
      if (suspension === 'taken' || suspension === 'taken_ack') phase = 'taken'
      else if (suspension === 'delivered' || suspension === 'delivered_ack') phase = 'delivered'
      else unavailable()
      // Acknowledgement suppresses repeats, never the stop itself. Accept
      // only previously issued notices, not predictions of a future stop.
      acknowledged = ack.delete(notice(decisionDigest, phase)) || suspension === phase + '_ack'
      if (phase === 'taken' && state === 'delivered') {
        phase = 'delivered'
        acknowledged = false
      }
    } else {
      if ((state !== 'taken' && state !== 'delivered') || valid.has(revisionDigest)) continue
      phase = state
    }
    const next = acknowledged ? phase + '_ack' : phase
    if (suspension !== next) set.run(next, bucket, decisionDigest)
    suspended.push(decisionDigest)
    if (!acknowledged) pending.push({ decisionDigest, noticeDigest: notice(decisionDigest, phase) })
  }
  // One unknown or stale acknowledgement rolls back the complete batch.
  if (ack.size) unavailable()
  return { suspended, pending }
}
