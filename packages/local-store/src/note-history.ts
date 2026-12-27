import type { DatabaseSync } from 'node:sqlite'
import { canonicalJson, sha256, type Digest, type ExperienceRevision } from '@aen/protocol'

export const LOCAL_NOTES = 'local.aen.notes'
export const RETESTED = 'local-strategy-retested'

// Editorial changes do not make a new strategy. Keep the boundary conservative:
// unrelated tasks, instructions and prerequisites must not inherit a veto by similarity.
export function noteStrategyKey(input: {
  family: string, strategy: string, avoid: string, riskClass?: string | undefined,
  requiredCapabilities?: readonly string[] | undefined,
}) {
  const text = (s: string) => s.normalize('NFC').trim().replace(/\s+/gu, ' ')
  return sha256(canonicalJson([input.family, text(input.strategy), text(input.avoid),
    input.riskClass ?? null, [...(input.requiredCapabilities ?? [])].sort()]))
}

export function hasDeclaredCapabilities(e: ExperienceRevision) {
  return !!e.applicability.requiredCapabilities?.length || e.governance.safetyLabels.includes('capabilities-declared')
}

export function noteKeyForRevision(e: ExperienceRevision) {
  return noteStrategyKey({
    family: e.task.taxonomy[0] ?? '', strategy: e.recipe?.strategy ?? e.summary,
    avoid: e.outOfScopeUses[0] ?? '',
    riskClass: e.governance.safetyLabels.includes('declared-risk:' + e.task.riskClass) ? e.task.riskClass : undefined,
    requiredCapabilities: e.applicability.requiredCapabilities?.map(c => c.path),
  })
}

export function initNoteIndex(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS local_note_keys (
      digest TEXT PRIMARY KEY REFERENCES objects(digest) ON DELETE CASCADE,
      strategy_key TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS local_note_strategy_idx ON local_note_keys(strategy_key);
    DELETE FROM local_note_keys;
  `)
}

export function noteIndexer(db: DatabaseSync) {
  const insert = db.prepare('INSERT OR IGNORE INTO local_note_keys(digest, strategy_key) VALUES (?, ?)')
  return (e: ExperienceRevision) => {
    if (e.namespace === LOCAL_NOTES && e.governance.visibility === 'private') insert.run(e.digest, noteKeyForRevision(e))
  }
}

export function latestNote(db: DatabaseSync, key: string, preferReviewed = false): ExperienceRevision | undefined {
  // Authoring follows the newest draft. A peer lookup must not let an
  // unreviewed title or tag change hide the last explicit local decision.
  const row = db.prepare(`
    SELECT o.canonical_json FROM local_note_keys k JOIN objects o ON o.digest = k.digest
    LEFT JOIN experience_reviews r ON r.object_digest = k.digest
    WHERE k.strategy_key = ?
    ORDER BY CASE WHEN ? AND r.state IN ('approved_private', 'rejected') THEN 1 ELSE 0 END DESC,
      o.stored_at DESC, o.revision DESC, o.digest LIMIT 1
  `).get(key, Number(preferReviewed))
  return row ? JSON.parse(String(row.canonical_json)) : undefined
}

// Approval, not drafting, retires the old revision. Revoking its successor cannot
// silently reactivate an older strategy whose approval has already been superseded.
export function supersededNote(db: DatabaseSync, e: ExperienceRevision) {
  return e.namespace === LOCAL_NOTES && !!db.prepare(`
    SELECT 1 FROM objects o JOIN experience_review_events r ON r.object_digest = o.digest
    WHERE o.object_type = 'experience_revision' AND o.ref_id = ? AND o.revision > ?
      AND r.state = 'approved_private' LIMIT 1
  `).get(e.experienceId, e.revision)
}

// Only the receiver's own adverse reports count, regardless of where the
// advice came from. A forwarded signal has team scope and carries no veto.
const localAdverse = `object_type = 'feedback'
  AND json_extract(canonical_json, '$.sharingScope') = 'local'
  AND (json_extract(canonical_json, '$.decision') = 'rolled_back'
    OR json_extract(canonical_json, '$.outcome') = 'harmful')`

// The strategy prefix is stable across different invitations and titles.
const peerPrefix = `substr(json_extract(canonical_json, '$.experienceRef.experienceId'),
  1, length('urn:aen:peer:') + 64 + 1)`

export function initPeerFeedbackIndex(db: DatabaseSync) {
  db.exec(`CREATE INDEX IF NOT EXISTS feedback_peer_strategy_idx ON objects(${peerPrefix}) WHERE ${localAdverse}`)
}

const adverseReports = `
  SELECT stored_at, ${peerPrefix} AS prefix, json_extract(canonical_json, '$.experienceRef.experienceId') AS ref_id,
    json_extract(canonical_json, '$.experienceRef.revision') AS revision,
    json_extract(canonical_json, '$.experienceRef.digest') AS digest
  FROM objects WHERE ${localAdverse}
`

// Peer projections are never stored as private notes. Match the complete v1
// reference, including its exact lesson digest, against each strategy in scope.
const peerReports = `
  SELECT k.strategy_key, f.stored_at FROM strategies k CROSS JOIN adverse f
  WHERE f.prefix = 'urn:aen:peer:' || substr(k.strategy_key, 8) || ':'
    AND f.revision = 1 AND f.ref_id = f.prefix || substr(f.digest, 8)
`

export function hasAdversePeerFeedback(db: DatabaseSync, key: Digest) {
  return db.prepare(`
    WITH strategies(strategy_key) AS (VALUES (?)), adverse AS (${adverseReports})
    ${peerReports} LIMIT 1
  `).get(key) !== undefined
}

/** A warning is a local projection. Never rewrite the note or transfer a positive outcome. */
export function noteWarnings(db: DatabaseSync, e: ExperienceRevision): string[] {
  if (e.namespace !== LOCAL_NOTES) return []
  const warnings: string[] = []
  if (!hasDeclaredCapabilities(e)) warnings.push('capabilities-unspecified')
  const key = noteKeyForRevision(e)
  // Include pre-v5 notes that had separate IDs for the very same strategy.
  // Exact refs prevent unrelated, invalid or non-local feedback from poisoning a note.
  // CROSS JOIN keeps SQLite probing both feedback indexes from the small set
  // of related strategies. Unary + strips SQLite's TEXT affinity for the
  // json_extract expression index without changing the digest value.
  const feedback = db.prepare(`
    WITH strategies(strategy_key) AS (
      SELECT ?
      UNION
      SELECT k.strategy_key FROM local_note_keys k JOIN objects o USING (digest)
      WHERE o.ref_id = ? AND o.revision <= ?
    ), adverse AS NOT MATERIALIZED (${adverseReports}), reports AS (
      SELECT k.strategy_key, f.stored_at FROM strategies s
      JOIN local_note_keys k USING (strategy_key) JOIN objects o USING (digest)
      CROSS JOIN adverse f WHERE f.digest = +o.digest AND o.ref_id = f.ref_id AND o.revision = f.revision
      UNION ALL
      ${peerReports}
    )
    SELECT MAX(strategy_key = ?) AS same_strategy, MAX(stored_at) AS last_report FROM reports
  `).get(key, e.experienceId, e.revision, key)
  if (feedback?.same_strategy) warnings.push('local-rollback-or-harm')
  else if (feedback?.last_report && !db.prepare(`
    SELECT 1 FROM objects o JOIN experience_review_events r ON r.object_digest = o.digest
    JOIN local_note_keys k ON k.digest = o.digest
    WHERE o.ref_id = ? AND o.revision <= ? AND k.strategy_key = ?
      AND r.state = 'approved_private' AND r.note = ? AND r.updated_at > ? LIMIT 1
  `).get(e.experienceId, e.revision, key, RETESTED, feedback.last_report)) {
    warnings.push('local-retest-required')
  }
  return warnings
}
