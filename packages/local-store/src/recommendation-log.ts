import type { DatabaseSync } from 'node:sqlite'
import { canonicalJson, sha256, type Digest } from '@aen/protocol'
import { z } from 'zod'
import { settleSubscriptions } from './subscription-quota.js'

const digest = z.string().regex(/^sha256:[0-9a-f]{64}$/)
const timestamp = z.iso.datetime({ offset: true })
  .refine(t => !/\.\d{4}/.test(t) && Number.isFinite(Date.parse(t)))
const envelope = { decisionDigest: digest, receivedAt: timestamp }
const requestId = z.uuid().refine(id => id === id.toLowerCase())
const lookup = { ...envelope, requestId }
const cost = z.number().nonnegative().nullable()
export const lookupRequestSchema = z.strictObject({
  ...lookup, kind: z.literal('lookup_request'), trigger: z.enum(['agent', 'recommendation', 'unknown']),
})
const entry = z.discriminatedUnion('kind', [
  lookupRequestSchema,
  z.strictObject({
    ...lookup, kind: z.literal('lookup_stop'), outcome: z.enum(['miss', 'failed', 'skipped']), cost,
  }),
  z.strictObject({
    ...lookup, kind: z.literal('lookup_read'), planDigest: digest, observationDigest: digest, cost,
  }),
  z.strictObject({ ...envelope, kind: z.literal('lookup_close'), requests: z.int().nonnegative() }),
  z.strictObject({ ...envelope, kind: z.literal('opened') }),
  z.strictObject({ ...envelope, kind: z.literal('undelivered') }),
  z.strictObject({ ...envelope, kind: z.enum(['delivered', 'injection', 'feedback']), objectDigest: digest }),
  z.strictObject({
    ...envelope, kind: z.literal('grade'),
    passed: z.boolean().nullable(), cost,
  }),
])
const batch = z.array(entry)
export type RecommendationRecord = z.infer<typeof entry>
export interface RecommendationCheckpoint {
  stream: Digest
  roster: Digest
  asOf: string
  /** Omit to read a sealed checkpoint. An empty array explicitly seals an empty batch. */
  append?: readonly RecommendationRecord[]
}

function unavailable(): never { throw new Error('Recommendation checkpoint unavailable') }

/** Internal storage boundary. LocalEvidenceStore holds the transaction
 * through validation. Never store the roster, task, AEXP bodies or free text. */
export function checkpoint<T>(
  db: DatabaseSync, request: RecommendationCheckpoint,
  inspect: (entries: readonly RecommendationRecord[], deleted: (digest: Digest) => boolean) => T,
  latestOnly = false,
) {
  const { stream, roster, asOf, append } = request
  if (latestOnly && append !== undefined) unavailable()
  const stamp = Date.parse(timestamp.parse(asOf))
  digest.parse(stream)
  digest.parse(roster)
  if (append !== undefined) {
    db.exec(`CREATE TABLE IF NOT EXISTS local_recommendation_log_v1 (
      stream TEXT NOT NULL, roster TEXT NOT NULL, stamp INTEGER NOT NULL,
      batch_json TEXT NOT NULL CHECK (json_valid(batch_json)), head TEXT NOT NULL,
      PRIMARY KEY (stream, stamp)
    ) WITHOUT ROWID`)
  } else if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='local_recommendation_log_v1'").get()) {
    unavailable()
  }

  if (latestOnly && db.prepare('SELECT 1 FROM local_recommendation_log_v1 WHERE stream = ? AND stamp > ? LIMIT 1')
    .get(stream, stamp)) unavailable()
  const prior = db.prepare(`SELECT roster, stamp, batch_json, head FROM local_recommendation_log_v1
    WHERE stream = ? AND stamp <= ? ORDER BY stamp`).all(stream, stamp)
  let head: Digest | null = null
  const entries: RecommendationRecord[] = []
  const seen = new Set<string>()
  function collect(records: RecommendationRecord[], at: number) {
    for (const row of records) {
      if (Date.parse(row.receivedAt) > at) throw new Error('Receipt after checkpoint')
      const key = canonicalJson(row)
      if (!seen.has(key)) entries.push(row)
      seen.add(key)
    }
  }
  const commit = (at: number, body: string): Digest => sha256(canonicalJson([stream, roster, head, at, body]))
  for (const row of prior) {
    if (row.roster !== roster || typeof row.stamp !== 'number' || typeof row.batch_json !== 'string' ||
        row.head !== commit(row.stamp, row.batch_json)) unavailable()
    head = row.head as Digest
    collect(batch.parse(JSON.parse(row.batch_json)), row.stamp)
  }
  const last = prior.at(-1)
  let added: RecommendationRecord[] = []
  if (append === undefined) {
    if (last?.stamp !== stamp) unavailable()
  } else {
    const records = batch.parse(append)
    const body = canonicalJson(records)
    if (last?.stamp === stamp) {
      if (last.batch_json !== body) throw new Error('Conflicting checkpoint retry')
    } else {
      if (db.prepare('SELECT 1 FROM local_recommendation_log_v1 WHERE stream = ? AND stamp > ?').get(stream, stamp))
        throw new Error('Cannot backdate a checkpoint')
      collect(records, stamp)
      added = records
      head = commit(stamp, body)
      db.prepare('INSERT INTO local_recommendation_log_v1(stream, roster, stamp, batch_json, head) VALUES (?, ?, ?, ?, ?)')
        .run(stream, roster, stamp, body, head)
    }
  }
  const tombstone = db.prepare('SELECT 1 FROM local_deletion_tombstones WHERE digest = ?')
  const result = inspect(entries, d => !!tombstone.get(d))
  if (result instanceof Promise) throw new Error('Expected a synchronous checkpoint audit')
  if (!head) unavailable()
  if (added.length) settleSubscriptions(db, added)
  return { head, result }
}
