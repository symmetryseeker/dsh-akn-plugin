import type { DatabaseSync } from 'node:sqlite'
import type { Digest, ExperienceRevision } from '@aen/protocol'
import { hasDeclaredCapabilities, LOCAL_NOTES } from './note-history.js'

export interface LocalLearningSource {
  sourceDigest: Digest
  trigger: 'repeated_failure' | 'rework' | 'breakthrough'
  fromSeq: number
  correctionSeq: number
  verificationSeq: number
}

// Extra reports are local metadata, never AEXP objects or links. The original
// trace is the stable anchor across editorial changes, not across new recipes.
export function initLearningSources(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS local_learning_sources (
      source_digest TEXT PRIMARY KEY,
      trace_digest TEXT NOT NULL REFERENCES objects(digest) ON DELETE CASCADE,
      trigger TEXT NOT NULL CHECK (trigger IN ('repeated_failure', 'rework', 'breakthrough')),
      from_seq INTEGER NOT NULL,
      correction_seq INTEGER NOT NULL,
      verification_seq INTEGER NOT NULL,
      recorded_at TEXT NOT NULL,
      CHECK (from_seq >= 1 AND from_seq < correction_seq AND correction_seq + 1 = verification_seq AND verification_seq <= 32)
    );
    CREATE INDEX IF NOT EXISTS local_learning_trace_idx ON local_learning_sources(trace_digest);
  `)
}

function anchor(e: ExperienceRevision) {
  const ref = e.evidenceRefs[0]
  if (e.namespace !== LOCAL_NOTES || e.governance.visibility !== 'private' ||
      !hasDeclaredCapabilities(e) || ref?.objectType !== 'trace_evidence' ||
      !ref.refId.startsWith(e.experienceId + ':v')) return
  return ref
}

// The original report is already stored on pre-v7 notes. Read it directly by
// digest. Neither a manual note nor arbitrary incoming links count as a report.
const reports = `
  WITH root AS (
    SELECT digest, stored_at, canonical_json AS doc FROM objects
    WHERE digest = ? AND object_type = 'trace_evidence' AND ref_id = ?
  ), sources AS (
    SELECT json_extract(doc, '$.source.sessionDigest') AS sourceDigest,
      json_extract(doc, '$.extensions."https://aen.dev/extensions/aen/local-learning".trigger') AS trigger,
      json_extract(doc, '$.eventRange.fromSeq') AS fromSeq,
      json_extract(doc, '$.extensions."https://aen.dev/extensions/aen/local-learning".correctionSeq') AS correctionSeq,
      json_extract(doc, '$.eventRange.toSeq') AS verificationSeq, stored_at AS recordedAt
    FROM root
    WHERE json_extract(doc, '$.source.harness') = 'aen-local-learner'
      AND json_extract(doc, '$.source.schemaNamespace') = 'urn:aen:structured-run'
      AND json_extract(doc, '$.source.mappingProfile') = 'reported-verification'
      AND json_extract(doc, '$.evidenceId') = 'urn:aen:note:' || substr(json_extract(doc, '$.source.sessionDigest'), 8) || ':v1:event'
      AND trigger IN ('repeated_failure', 'rework', 'breakthrough')
      AND correctionSeq + 1 = verificationSeq AND fromSeq < correctionSeq
    UNION ALL
    SELECT source_digest, trigger, from_seq, correction_seq, verification_seq, recorded_at
    FROM root JOIN local_learning_sources ON trace_digest = root.digest
  )
`

export function localLearningSources(db: DatabaseSync, e: ExperienceRevision) {
  const ref = anchor(e)
  if (!ref) return []
  return db.prepare(reports + 'SELECT * FROM sources ORDER BY recordedAt, sourceDigest')
    .all(ref.digest, ref.refId) as unknown as Array<LocalLearningSource & { recordedAt: string }>
}

export function localLearningSupport(db: DatabaseSync, e: ExperienceRevision): number {
  const ref = anchor(e)
  if (!ref) return 0
  return Number(db.prepare(reports + 'SELECT count(*) AS n FROM sources').get(ref.digest, ref.refId)?.n)
}

export function addLearningSource(db: DatabaseSync, e: ExperienceRevision, source: LocalLearningSource) {
  const ref = anchor(e)
  if (!ref) return false
  // The first reported run named its own note. Replaying it must not attach
  // that run a second time, even if a later manual edit used the same text.
  const initialId = 'urn:aen:note:' + source.sourceDigest.slice(7)
  if (e.experienceId === initialId || db.prepare(`SELECT 1 FROM objects
      WHERE ref_id = ? AND object_type = 'experience_revision' LIMIT 1`).get(initialId)) return false
  const added = db.prepare(`
    INSERT INTO local_learning_sources(source_digest, trace_digest, trigger, from_seq, correction_seq,
      verification_seq, recorded_at)
    SELECT ?, digest, ?, ?, ?, ?, ? FROM objects
    WHERE digest = ? AND ref_id = ? AND object_type = 'trace_evidence'
    ON CONFLICT(source_digest) DO NOTHING
  `).run(source.sourceDigest, source.trigger, source.fromSeq, source.correctionSeq,
    source.verificationSeq, new Date().toISOString(), ref.digest, ref.refId)
  return added.changes === 1
}
