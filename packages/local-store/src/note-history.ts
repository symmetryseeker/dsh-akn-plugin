import type { DatabaseSync } from 'node:sqlite'
import { canonicalJson, sha256, type ExperienceRevision } from '@aen/protocol'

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

function noteKeyForRevision(e: ExperienceRevision) {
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

export function latestNote(db: DatabaseSync, key: string): ExperienceRevision | undefined {
  const row = db.prepare(`
    SELECT o.canonical_json FROM local_note_keys k JOIN objects o ON o.digest = k.digest
    WHERE k.strategy_key = ? ORDER BY o.stored_at DESC, o.revision DESC, o.digest LIMIT 1
  `).get(key)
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

/** A warning is a local projection. Never rewrite the note or transfer a positive outcome. */
export function noteWarnings(db: DatabaseSync, e: ExperienceRevision): string[] {
  if (e.namespace !== LOCAL_NOTES) return []
  const warnings: string[] = []
  if (!hasDeclaredCapabilities(e)) warnings.push('capabilities-unspecified')
  const key = noteKeyForRevision(e)
  // Include pre-v5 notes that had separate IDs for the very same strategy.
  // Exact refs prevent unrelated, invalid or non-local feedback from poisoning a note.
  const feedback = db.prepare(`
    WITH related AS (
      SELECT digest FROM local_note_keys WHERE strategy_key = ?
      UNION
      SELECT digest FROM objects WHERE object_type = 'experience_revision' AND ref_id = ? AND revision <= ?
    )
    SELECT MAX(k.strategy_key = ?) AS same_strategy, MAX(f.stored_at) AS last_report
    FROM related JOIN objects o USING (digest) JOIN local_note_keys k USING (digest)
    JOIN objects f ON f.object_type = 'feedback' AND json_extract(f.canonical_json, '$.experienceRef.digest') = o.digest
    WHERE json_extract(f.canonical_json, '$.experienceRef.experienceId') = o.ref_id
      AND json_extract(f.canonical_json, '$.experienceRef.revision') = o.revision
      AND json_extract(f.canonical_json, '$.sharingScope') = 'local'
      AND (json_extract(f.canonical_json, '$.decision') = 'rolled_back'
        OR json_extract(f.canonical_json, '$.outcome') = 'harmful')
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
