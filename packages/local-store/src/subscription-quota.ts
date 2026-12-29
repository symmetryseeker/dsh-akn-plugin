import type { DatabaseSync } from 'node:sqlite'
import { canonicalJson, sha256 } from '@aen/protocol'
import { z } from 'zod'
import type { RecommendationRecord } from './recommendation-log.js'

const digest = z.string().regex(/^sha256:[0-9a-f]{64}$/)
const sources = z.array(digest).min(1)
const identity = z.strictObject({
  scopeDigest: digest, receiverDigest: digest, opportunityId: z.uuid().refine(s => s === s.toLowerCase()),
  maxOffers: z.int().nonnegative(), windowMs: z.int().positive(), cooldownMs: z.int().nonnegative(),
})
const hold = z.strictObject({
  decisionDigest: digest, planDigest: digest, sourceKeys: sources, expiresAtMs: z.int(),
})
export type QuotaIdentity = z.input<typeof identity>
export type SubscriptionHold = z.input<typeof hold>

function unavailable(): never { throw new Error('Subscription quota unavailable') }

function initialized(db: DatabaseSync) {
  const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type='table'
    AND name IN ('local_subscription_limits_v1', 'local_subscription_holds_v1')`).all()
  if (tables.length === 1) unavailable()
  return tables.length === 2
}

// Each operation runs inside LocalEvidenceStore's BEGIN IMMEDIATE. No host hook
// or evidence read runs under that lock. Use the clock *after* lock acquisition.
function advance(db: DatabaseSync, bucket: string, now: number) {
  const result = db.prepare(`UPDATE local_subscription_limits_v1 SET last_ms = ?
    WHERE bucket = ? AND last_ms <= ?`).run(now, bucket, now)
  if (result.changes !== 1) unavailable()
}

function open(db: DatabaseSync, key: QuotaIdentity, init: boolean) {
  const { scopeDigest, receiverDigest, opportunityId, ...limits } = identity.parse(key)
  const bucket = sha256(canonicalJson([scopeDigest, receiverDigest]))
  const slot = sha256(canonicalJson([bucket, opportunityId]))
  const config = sha256(canonicalJson(limits))
  const now = Date.now()
  if (init) {
    if (!initialized(db)) db.exec(`CREATE TABLE local_subscription_limits_v1 (
      bucket TEXT PRIMARY KEY, config TEXT NOT NULL, last_ms INTEGER NOT NULL
    ) WITHOUT ROWID;
    CREATE TABLE local_subscription_holds_v1 (
      slot TEXT PRIMARY KEY, bucket TEXT NOT NULL REFERENCES local_subscription_limits_v1(bucket),
      decision TEXT NOT NULL UNIQUE, plan TEXT NOT NULL, sources TEXT NOT NULL CHECK(json_valid(sources)),
      state TEXT NOT NULL CHECK(state IN ('reserved','taken','delivered','undelivered')),
      stamp INTEGER NOT NULL, expires INTEGER NOT NULL, receipt TEXT
    ) WITHOUT ROWID;
    CREATE INDEX local_subscription_active_v1 ON local_subscription_holds_v1(bucket,state,stamp)`)
    db.prepare('INSERT OR IGNORE INTO local_subscription_limits_v1 VALUES (?,?,?)').run(bucket, config, now)
  }
  if (db.prepare('SELECT config FROM local_subscription_limits_v1 WHERE bucket = ?').get(bucket)?.config !== config)
    unavailable()
  advance(db, bucket, now)
  return { bucket, slot, now, ...limits }
}

function capacity(db: DatabaseSync, key: QuotaIdentity, init: boolean) {
  const context = open(db, key, init)
  const { bucket, slot, now, maxOffers, windowMs, cooldownMs } = context
  if (db.prepare('SELECT 1 FROM local_subscription_holds_v1 WHERE slot = ?').get(slot))
    throw new Error('Subscription opportunity already reserved')
  // A taken offer has an unknown delivery outcome, even past capsule expiry.
  const active = db.prepare(`SELECT state, sources, stamp FROM local_subscription_holds_v1
    WHERE bucket = ? AND (state = 'taken' OR (state = 'reserved' AND expires > ?)
      OR (state = 'delivered' AND stamp > ?))`).all(bucket, now, now - Math.max(windowMs, cooldownMs))
  let remainingOffers = maxOffers
  const recent = new Set<string>()
  for (const row of active) {
    if (typeof row.stamp !== 'number' || typeof row.sources !== 'string') unavailable()
    if (row.state !== 'delivered' || row.stamp > now - windowMs) remainingOffers--
    if (row.state !== 'delivered' || row.stamp > now - cooldownMs)
      for (const source of sources.parse(JSON.parse(row.sources))) recent.add(source)
  }
  if (remainingOffers < 0) unavailable()
  return { ...context, remainingOffers, recent }
}

export function subscriptionCapacity(db: DatabaseSync, key: QuotaIdentity) {
  const { remainingOffers, recent } = capacity(db, key, true)
  return { remainingOffers, recentSourceKeys: [...recent].sort() }
}

export function reserveSubscription(db: DatabaseSync, key: QuotaIdentity, request: SubscriptionHold) {
  const { decisionDigest, planDigest, sourceKeys, expiresAtMs } = hold.parse(request)
  const { slot, bucket, now, remainingOffers, recent } = capacity(db, key, false)
  if (now >= expiresAtMs) return 'expired' as const
  if (!remainingOffers) return 'quota' as const
  if (sourceKeys.some(source => recent.has(source))) return 'cooldown' as const
  db.prepare(`INSERT INTO local_subscription_holds_v1
    (slot,bucket,decision,plan,sources,state,stamp,expires) VALUES (?,?,?,?,?,'reserved',?,?)`)
    .run(slot, bucket, decisionDigest, planDigest, canonicalJson(sourceKeys), now, expiresAtMs)
  return 'reserved' as const
}

export function takeSubscription(db: DatabaseSync, key: QuotaIdentity, decision: string) {
  const { slot, now } = open(db, key, false)
  return db.prepare(`UPDATE local_subscription_holds_v1 SET state = 'taken', stamp = ?
    WHERE slot = ? AND decision = ? AND state = 'reserved' AND expires > ?`)
    .run(now, slot, digest.parse(decision), now).changes === 1
}

// Called only for newly appended, validated journal batches. A failure rolls
// back both the ABS checkpoint and every quota change in that batch.
export function settleSubscriptions(db: DatabaseSync, records: readonly RecommendationRecord[]) {
  if (!initialized(db)) return
  const get = db.prepare('SELECT * FROM local_subscription_holds_v1 WHERE decision = ?')
  for (const entry of records) {
    if (entry.kind !== 'delivered' && entry.kind !== 'undelivered') continue
    const row = get.get(entry.decisionDigest)
    if (!row) continue // ordinary unmetered decision
    const receipt = sha256(canonicalJson(entry))
    if (row.receipt === receipt) continue
    const now = Date.now()
    const received = Date.parse(entry.receivedAt)
    if (row.receipt !== null || typeof row.bucket !== 'string' || typeof row.stamp !== 'number' ||
        received < row.stamp || received > now ||
        (entry.kind === 'delivered' && (row.state !== 'taken' || entry.objectDigest !== row.plan))) unavailable()
    advance(db, row.bucket, now)
    db.prepare(`UPDATE local_subscription_holds_v1 SET state = ?, stamp = ?, receipt = ?
      WHERE decision = ?`).run(entry.kind, now, receipt, entry.decisionDigest)
  }
}
