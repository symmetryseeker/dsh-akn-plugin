import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  canonicalJson,
  toObjectRef,
  validateProtocolObject,
  type Digest,
  type Contention,
  type ExperienceRevision,
  type FeedbackEvent,
  type JsonRecord,
  type ObjectRef,
  type Revocation,
} from '@aen/protocol'

import { ftsText, localQuery } from './query.js'
import { checkpoint, type RecommendationCheckpoint, type RecommendationRecord } from './recommendation-log.js'
import { reconcileStops, type SubscriptionStopRequest } from './subscription-stops.js'
import {
  subscriptionCapacity, reserveSubscription, takeSubscription, type QuotaIdentity, type SubscriptionHold,
} from './subscription-quota.js'
export { lookupRequestSchema, type RecommendationRecord } from './recommendation-log.js'
import { addLearningSource, initLearningSources, localLearningSources, localLearningSupport,
  type LocalLearningSource } from './learning.js'
export type { LocalLearningSource } from './learning.js'
export * from './measurement.js'
import {
  hasAdversePeerFeedback, initNoteIndex, initPeerFeedbackIndex, latestNote,
  noteIndexer, noteWarnings, supersededNote, RETESTED,
} from './note-history.js'
export { noteStrategyKey, noteKeyForRevision, hasDeclaredCapabilities, LOCAL_NOTES, RETESTED } from './note-history.js'

const SCHEMA_VERSION = 7

export type ExperienceReviewState =
  | 'draft'
  | 'approved_private'
  | 'rejected'
  | 'public_requested'

export interface ExperienceReviewRecord {
  objectDigest: Digest
  state: ExperienceReviewState
  reviewerActorId: string
  note?: string
  updatedAt: string
}

export interface ExperienceReviewEvent extends ExperienceReviewRecord {
  eventId: number
}

export interface LocalExperienceSearchHit {
  digest: Digest
  experienceId: string
  revision: number
  title: string
  summary: string
  state: ExperienceReviewState
  score: number
  lexicalMatch?: string
}

export interface LocalSessionRecord {
  sessionDigest: Digest
  sourceName: string
  importedAt: string
  rawInputDigest?: Digest
  localLocator?: string
}

export interface EvidenceObjectInput {
  object: JsonRecord
  role?: string
}

export interface EvidenceImportBatch {
  session?: LocalSessionRecord
  objects: EvidenceObjectInput[]
}

export interface StoredObjectSummary {
  digest: Digest
  objectType: string
  refId: string
  revision?: number
  storedAt: string
}

export interface LocalDeletionTombstone {
  digest: Digest
  objectType: string
  refId: string
  revision?: number
  reason: string
  deletedAt: string
}

export interface StoredEpisodeSummary extends StoredObjectSummary {
  episodeId: string
  outcome: string
  fromSeq: number
  toSeq: number
  sessionDigest: Digest
}

export interface ObjectLink {
  relation: string
  targetDigest: Digest
  targetType?: string
  targetId?: string
}

export interface InspectedObject {
  object: JsonRecord
  summary: StoredObjectSummary
  outgoing: ObjectLink[]
  incoming: Array<ObjectLink & { sourceDigest: Digest; sourceType: string; sourceId: string }>
  sessions: Array<{ sessionDigest: Digest; role: string }>
}

interface ObjectRow {
  digest: string
  object_type: string
  ref_id: string
  revision: number | null
  canonical_json: string
  stored_at: string
}

interface LinkRow {
  relation: string
  target_digest: string
  target_type: string | null
  target_id: string | null
}

interface IncomingLinkRow extends LinkRow {
  source_digest: string
  source_type: string
  source_id: string
}

interface ExperienceReviewRow {
  object_digest: string
  state: ExperienceReviewState
  reviewer_actor_id: string
  note: string | null
  updated_at: string
}

interface ExperienceReviewEventRow extends ExperienceReviewRow {
  event_id: number
}

interface ExperienceSearchRow {
  digest: string
  ref_id: string
  revision: number
  canonical_json: string
  state: ExperienceReviewState | null
  score: number
  primary_hit: number
  secondary_hit: number
}

function isRecord(value: unknown): value is JsonRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function assertProtocolObject(value: JsonRecord): ObjectRef {
  const validation = validateProtocolObject(value)
  if (!validation.ok) {
    throw new Error(
      `cannot store invalid AEXP object: ${validation.issues
        .map((issue) => `${issue.code} ${issue.path}: ${issue.message}`)
        .join('; ')}`,
    )
  }
  return toObjectRef(value)
}

function summary(row: ObjectRow): StoredObjectSummary {
  return {
    digest: row.digest as Digest,
    objectType: row.object_type,
    refId: row.ref_id,
    ...(row.revision === null ? {} : { revision: row.revision }),
    storedAt: row.stored_at,
  }
}

function objectRefs(value: JsonRecord): Array<{ relation: string; ref: ObjectRef }> {
  const refs: Array<{ relation: string; ref: ObjectRef }> = []
  const stack: Array<{ value: unknown; path: string }> = [{ value, path: '' }]
  const visited = new WeakSet<object>()
  while (stack.length > 0) {
    const item = stack.pop()
    if (item === undefined || item.value === null || typeof item.value !== 'object') continue
    if (visited.has(item.value)) continue
    visited.add(item.value)
    if (isRecord(item.value)) {
      if (
        typeof item.value.objectType === 'string' &&
        typeof item.value.refId === 'string' &&
        typeof item.value.digest === 'string' &&
        item.value.digest.startsWith('sha256:')
      ) {
        refs.push({ relation: item.path || 'object_ref', ref: item.value as unknown as ObjectRef })
        continue
      }
      for (const [key, child] of Object.entries(item.value)) {
        stack.push({ value: child, path: item.path === '' ? key : `${item.path}.${key}` })
      }
    } else if (Array.isArray(item.value)) {
      item.value.forEach((child, index) =>
        stack.push({ value: child, path: `${item.path}[${index}]` }),
      )
    }
  }
  return refs
}

const INSERT_EXPERIENCE_FTS = `
  INSERT INTO experience_fts(digest, title, summary, task, recipe, cases)
  VALUES (?, ?, ?, ?, ?, ?)
`

// Operators can inspect the latest draft. Also keep the last approved local note
// eligible while later edits are pending. A withdrawn successor still retires it.
const SEARCHABLE_REVISION = `
  (o.revision = (SELECT MAX(v.revision) FROM objects v
    WHERE v.object_type = 'experience_revision' AND v.ref_id = o.ref_id)
  OR (r.state = 'approved_private' AND EXISTS (SELECT 1 FROM local_note_keys k WHERE k.digest = o.digest)
    AND NOT EXISTS (
      SELECT 1 FROM objects v JOIN experience_review_events a ON a.object_digest = v.digest
      WHERE v.object_type = 'experience_revision' AND v.ref_id = o.ref_id AND v.revision > o.revision
        AND a.state = 'approved_private'
    )))`

// Only affirmative fields can supply search terms. Keep exclusions, stop
// conditions and counterexamples on the immutable object for readers.
function searchableExperience(experience: ExperienceRevision): string[] {
  const { task, recipe, cases } = experience
  const taskText = [task.intent, ...task.taxonomy, ...experience.intendedUses]
  const instructions = recipe ? [recipe.strategy, ...recipe.steps.map(step => step.instruction)] : []
  const positiveCases = (cases ?? []).flatMap(({ positive }) =>
    [positive.contextSummary, positive.actionSummary, positive.outcomeSummary])
  return [
    experience.title, experience.summary,
    [...new Set(taskText)].join('\n'),
    [...new Set(instructions)].join('\n'),
    positiveCases.join('\n'),
  ].map(ftsText)
}

function scalarDigestLinks(value: JsonRecord): ObjectLink[] {
  const links: ObjectLink[] = []
  if (value.objectType === 'trace_evidence' && typeof value.episodeDigest === 'string') {
    links.push({
      relation: 'episodeDigest',
      targetDigest: value.episodeDigest as Digest,
      targetType: 'task_episode',
    })
  }
  if (value.objectType === 'observation' && isRecord(value.configurationCell)) {
    const digest = value.configurationCell.harnessManifestDigest
    if (typeof digest === 'string') {
      links.push({
        relation: 'configurationCell.harnessManifestDigest',
        targetDigest: digest as Digest,
        targetType: 'harness_manifest',
      })
    }
  }
  return links
}

type DirectoryLink = { digest: Digest; objectType: string; refId?: string; revision?: number }
interface DirectoryObject {
  ref: ObjectRef
  object: JsonRecord
  dependencies: DirectoryLink[]
}

// Rebuild from the immutable body. Deleting a target removes rows from
// object_links, which must never turn a dependent into an independent root.
function directoryLinks(object: JsonRecord): DirectoryLink[] {
  const links: DirectoryLink[] = objectRefs(object).map(r => r.ref)
  for (const link of scalarDigestLinks(object)) {
    if (link.targetType) links.push({ digest: link.targetDigest, objectType: link.targetType })
  }
  for (const ref of [object.supersedes, object.experienceRef]) {
    if (isRecord(ref) && typeof ref.experienceId === 'string' &&
        typeof ref.revision === 'number' && typeof ref.digest === 'string')
      links.push({ objectType: 'experience_revision', digest: ref.digest as Digest,
        refId: ref.experienceId, revision: ref.revision })
  }
  return links
}

export class LocalEvidenceStore {
  readonly path: string
  readonly #db: DatabaseSync

  constructor(path: string) {
    this.path = path === ':memory:' ? path : resolve(path)
    if (path !== ':memory:') mkdirSync(dirname(this.path), { recursive: true })
    this.#db = new DatabaseSync(this.path)
    // Give simultaneous completion hooks time to finish their short write transactions.
    this.#db.exec('PRAGMA busy_timeout = 1000')
    this.#db.exec('PRAGMA foreign_keys = ON')
    try {
      this.#db.exec('PRAGMA journal_mode = WAL')
    } catch (error) {
      // Two first opens can race while upgrading a shared journal lock.
      // SQLITE_BUSY skips the busy handler here. Wait for the writer before retrying.
      if ((error as { errcode?: number }).errcode !== 5) throw error
      this.#db.exec('BEGIN IMMEDIATE; COMMIT')
      this.#db.exec('PRAGMA journal_mode = WAL')
    }
    this.#db.exec('PRAGMA secure_delete = ON')
    this.#migrate()
  }

  #transaction<T>(operation: () => T): T {
    this.#db.exec('BEGIN IMMEDIATE')
    try {
      const value = operation()
      this.#db.exec('COMMIT')
      return value
    } catch (error) {
      this.#db.exec('ROLLBACK')
      throw error
    }
  }

  #migrate(): void {
    // A normal open is read-only here. Serialize the entire upgrade on older
    // or empty stores, and recheck the version after acquiring the writer lock.
    if (this.#db.prepare('PRAGMA user_version').get()?.user_version === SCHEMA_VERSION) return
    this.#transaction(() => this.#migrateLocked())
  }

  #migrateLocked(): void {
    const versionRow = this.#db.prepare('PRAGMA user_version').get() as
      | { user_version: number }
      | undefined
    let version = versionRow?.user_version ?? 0
    if (version > SCHEMA_VERSION) {
      throw new Error(`local evidence store schema ${version} is newer than supported ${SCHEMA_VERSION}`)
    }
    if (version === 0) {
      this.#db.exec(`
        CREATE TABLE objects (
          digest TEXT PRIMARY KEY,
          object_type TEXT NOT NULL,
          ref_id TEXT NOT NULL,
          revision INTEGER,
          canonical_json TEXT NOT NULL CHECK (json_valid(canonical_json)),
          stored_at TEXT NOT NULL,
          UNIQUE (object_type, ref_id, revision)
        );
        CREATE INDEX objects_type_idx ON objects(object_type, stored_at);
        CREATE INDEX objects_identity_idx ON objects(ref_id, object_type);

        CREATE TABLE object_links (
          source_digest TEXT NOT NULL REFERENCES objects(digest) ON DELETE CASCADE,
          relation TEXT NOT NULL,
          target_digest TEXT NOT NULL,
          target_type TEXT,
          target_id TEXT,
          PRIMARY KEY (source_digest, relation, target_digest)
        );
        CREATE INDEX object_links_target_idx ON object_links(target_digest);

        CREATE TABLE sessions (
          session_digest TEXT PRIMARY KEY,
          source_name TEXT NOT NULL,
          imported_at TEXT NOT NULL,
          raw_input_digest TEXT,
          local_locator TEXT
        );

        CREATE TABLE session_objects (
          session_digest TEXT NOT NULL REFERENCES sessions(session_digest) ON DELETE CASCADE,
          object_digest TEXT NOT NULL REFERENCES objects(digest) ON DELETE CASCADE,
          role TEXT NOT NULL,
          PRIMARY KEY (session_digest, object_digest, role)
        );
        CREATE INDEX session_objects_object_idx ON session_objects(object_digest);

        PRAGMA user_version = 1;
      `)
      version = 1
    }
    if (version === 1) {
      this.#db.exec(`
        CREATE TABLE experience_reviews (
          object_digest TEXT PRIMARY KEY REFERENCES objects(digest) ON DELETE CASCADE,
          state TEXT NOT NULL CHECK (state IN ('draft', 'approved_private', 'rejected', 'public_requested')),
          reviewer_actor_id TEXT NOT NULL,
          note TEXT,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE experience_review_events (
          event_id INTEGER PRIMARY KEY AUTOINCREMENT,
          object_digest TEXT NOT NULL REFERENCES objects(digest) ON DELETE CASCADE,
          state TEXT NOT NULL CHECK (state IN ('draft', 'approved_private', 'rejected', 'public_requested')),
          reviewer_actor_id TEXT NOT NULL,
          note TEXT,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX experience_review_events_object_idx
          ON experience_review_events(object_digest, event_id);

        CREATE VIRTUAL TABLE experience_fts USING fts5(
          digest UNINDEXED,
          title,
          summary,
          task,
          recipe,
          cases,
          tokenize = 'unicode61'
        );

        PRAGMA user_version = 2;
      `)
      version = 2
    }
    if (version === 2) {
      this.#db.exec(`
        CREATE TABLE local_deletion_tombstones (
          digest TEXT PRIMARY KEY,
          object_type TEXT NOT NULL,
          ref_id TEXT NOT NULL,
          revision INTEGER,
          reason TEXT NOT NULL,
          deleted_at TEXT NOT NULL
        );
        CREATE INDEX local_deletion_tombstones_identity_idx
          ON local_deletion_tombstones(ref_id, object_type, revision);

        PRAGMA user_version = 3;
      `)
      version = 3
    }
    if (version === 3 || version === 4) {
      // v3 stored raw JSON and v4 tokenized that JSON. Rebuild both from the
      // original validated objects once, atomically, using the live write path.
      this.#db.exec(`
        CREATE INDEX IF NOT EXISTS feedback_experience_idx
          ON objects(json_extract(canonical_json, '$.experienceRef.digest'))
          WHERE object_type = 'feedback';
        DELETE FROM experience_fts;
      `)
      initNoteIndex(this.#db)
      const indexNote = noteIndexer(this.#db)
      const revisions = this.#db.prepare("SELECT digest, canonical_json FROM objects WHERE object_type = 'experience_revision'")
      const insert = this.#db.prepare(INSERT_EXPERIENCE_FTS)
      for (const row of revisions.iterate() as Iterable<{ digest: string; canonical_json: string }>) {
        const experience = JSON.parse(row.canonical_json) as ExperienceRevision
        indexNote(experience)
        insert.run(row.digest, ...searchableExperience(experience))
      }
      version = 5
    }
    if (version === 5) {
      initPeerFeedbackIndex(this.#db)
      this.#db.exec('CREATE TABLE IF NOT EXISTS local_peer_reads (ref_hash TEXT PRIMARY KEY)')
      version = 6
    }
    if (version === 6) {
      initLearningSources(this.#db)
      this.#db.exec('PRAGMA user_version = 7')
    }
  }

  close(): void {
    this.#db.close()
  }

  /** Trusted local directory builder only. One consistent read across
   * revisions, denials and evidence, even with another WAL writer. */
  directorySnapshot(roots: ReadonlySet<Digest>, readable: ReadonlySet<Digest>) {
    return this.#directorySnapshot(roots, readable, true)
  }

  #directorySnapshot(roots: ReadonlySet<Digest>, readable: ReadonlySet<Digest>, standalone: boolean) {
    if (standalone) this.#db.exec('BEGIN')
    try {
      const objects = new Map<Digest, DirectoryObject>()
      const blocked = new Set<Digest>()
      const withdrawn = new Set<string>()
      // A missing control record has lost its list of affected objects. Do not
      // silently turn removal of the denial into a fresh grant.
      if (this.#db.prepare(`SELECT 1 FROM local_deletion_tombstones t
          WHERE t.object_type IN ('revocation', 'contention')
          AND NOT EXISTS (SELECT 1 FROM objects o WHERE o.digest = t.digest)`).get())
        throw new Error('Incomplete directory governance history')
      for (const row of this.listObjects('revocation')) {
        const record = this.getByDigest(row.digest) as Revocation
        if (!validateProtocolObject(record).ok || record.digest !== row.digest)
          throw new Error('Invalid directory revocation')
        for (const digest of record.affectedDigests) blocked.add(digest)
        blocked.add(record.target.digest)
        if (record.scope === 'experience' && record.target.objectType === 'experience_revision')
          withdrawn.add(record.target.refId)
      }
      const now = new Date()
      for (const row of this.listObjects('contention')) {
        const record = this.getByDigest(row.digest) as Contention
        if (!validateProtocolObject(record).ok || record.digest !== row.digest)
          throw new Error('Invalid directory contention')
        if (!blocked.has(record.digest) && (!record.resolvedAt || record.resolution === 'unresolved' ||
            Date.parse(record.resolvedAt) > now.getTime())) blocked.add(record.claimRef.experienceRef.digest)
      }
      const deleted = this.#db.prepare('SELECT 1 FROM local_deletion_tombstones WHERE digest = ?')
      const approved = this.#db.prepare("SELECT 1 FROM experience_reviews WHERE object_digest = ? AND state = 'approved_private'")
      const seen = new Set<Digest>()
      const pending = [...roots]
      while (pending.length) {
        const digest = pending.pop()!
        if (seen.has(digest) || !readable.has(digest)) continue
        seen.add(digest)
        if (blocked.has(digest) || deleted.get(digest)) continue
        const object = this.getByDigest(digest)
        if (!object || object.digest !== digest || !validateProtocolObject(object).ok) continue
        const ref = toObjectRef(object)
        if (ref.objectType === 'experience_revision') {
          const revision = object as unknown as ExperienceRevision
          if (!approved.get(digest) || withdrawn.has(ref.refId) || this.isSupersededNote(revision) ||
              this.localNoteWarnings(revision).length) continue
        }
        if (typeof object.createdAt === 'string' && Date.parse(object.createdAt) > now.getTime()) continue
        if (typeof object.expiresAt === 'string' && Date.parse(object.expiresAt) <= now.getTime()) continue
        const dependencies = directoryLinks(object)
        objects.set(digest, { ref, object, dependencies })
        for (const link of dependencies) pending.push(link.digest)
      }
      return { objects, now }
    } finally {
      if (standalone) this.#db.exec('ROLLBACK')
    }
  }

  /** Trusted local adapter. Reconcile only nominated, already known decisions.
   * Inspect is a synchronous directory projection, never a host callback. */
  reconcileSubscriptionStops(
    request: SubscriptionStopRequest, permitted: ReadonlySet<Digest>, readable: ReadonlySet<Digest>,
    inspect: (snapshot: ReturnType<LocalEvidenceStore['directorySnapshot']>) => ReadonlySet<Digest>,
  ) {
    return this.#transaction(() => reconcileStops(this.#db, request, roots => {
      const allowed = new Set([...roots].filter(d => permitted.has(d)))
      return allowed.size ? inspect(this.#directorySnapshot(allowed, readable, false)) : new Set<Digest>()
    }))
  }

  /** Trusted local adapter only. Capacity is advisory until the atomic reservation. */
  subscriptionCapacity(key: QuotaIdentity) {
    return this.#transaction(() => subscriptionCapacity(this.#db, key))
  }

  reserveSubscription(key: QuotaIdentity, hold: SubscriptionHold) {
    return this.#transaction(() => reserveSubscription(this.#db, key, hold))
  }

  takeSubscription(key: QuotaIdentity, decision: string) {
    return this.#transaction(() => takeSubscription(this.#db, key, decision))
  }

  /** One local read snapshot across all current checkpoints and directory dependencies.
   * Trusted synchronous adapter only. Reject a concurrent commit, even to an unrelated stream. */
  inspectCurrentRecommendations<T>(
    inspect: (reader: Pick<LocalEvidenceStore, 'recommendationCheckpoint' | 'getByDigest' | 'directorySnapshot'> & {
      deleted(digest: Digest): boolean
    }) => T,
  ): T {
    const version = this.#db.prepare('PRAGMA data_version')
    const before = version.get()!.data_version
    let active = true
    const check = () => { if (!active) throw new Error('Closed recommendation snapshot') }
    let result: T
    this.#db.exec('BEGIN')
    try {
      result = inspect({
        deleted: digest => {
          check()
          return !!this.#db.prepare('SELECT 1 FROM local_deletion_tombstones WHERE digest = ?').get(digest)
        },
        recommendationCheckpoint: (request, audit) => {
          check()
          return checkpoint(this.#db, request, (entries, deleted) =>
            audit(entries, digest => { check(); return deleted(digest) }), true)
        },
        getByDigest: digest => { check(); return this.getByDigest(digest) },
        directorySnapshot: (roots, readable) => { check(); return this.#directorySnapshot(roots, readable, false) },
      })
      if (result instanceof Promise) throw new Error('Expected synchronous recommendation inspection')
    } finally {
      active = false
      this.#db.exec('ROLLBACK')
    }
    if (version.get()!.data_version !== before) throw new Error('Recommendation snapshot changed')
    return result
  }

  /** Trusted local adapter only. A failed replay rolls back the entire batch. */
  recommendationCheckpoint<T>(
    request: RecommendationCheckpoint,
    inspect: (entries: readonly RecommendationRecord[], deleted: (digest: Digest) => boolean) => T,
  ) {
    return this.#transaction(() => checkpoint(this.#db, request, inspect))
  }

  // Evaluate a conditional append under the same write lock as all its objects.
  putBatch(batch: EvidenceImportBatch, shouldAppend?: () => boolean): StoredObjectSummary[] {
    const insertObject = this.#db.prepare(`
      INSERT INTO objects(digest, object_type, ref_id, revision, canonical_json, stored_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(digest) DO NOTHING
    `)
    const existingObject = this.#db.prepare('SELECT canonical_json FROM objects WHERE digest = ?')
    const insertLink = this.#db.prepare(`
      INSERT OR IGNORE INTO object_links(source_digest, relation, target_digest, target_type, target_id)
      VALUES (?, ?, ?, ?, ?)
    `)
    const insertSession = this.#db.prepare(`
      INSERT INTO sessions(session_digest, source_name, imported_at, raw_input_digest, local_locator)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(session_digest) DO UPDATE SET
        source_name = excluded.source_name,
        imported_at = excluded.imported_at,
        raw_input_digest = COALESCE(excluded.raw_input_digest, sessions.raw_input_digest),
        local_locator = COALESCE(excluded.local_locator, sessions.local_locator)
    `)
    const linkSession = this.#db.prepare(`
      INSERT OR IGNORE INTO session_objects(session_digest, object_digest, role) VALUES (?, ?, ?)
    `)
    const deleteSearch = this.#db.prepare('DELETE FROM experience_fts WHERE digest = ?')
    const insertSearch = this.#db.prepare(INSERT_EXPERIENCE_FTS)
    const indexNote = noteIndexer(this.#db)

    return this.#transaction(() => {
      if (shouldAppend && !shouldAppend()) return []
      if (batch.session !== undefined) {
        insertSession.run(
          batch.session.sessionDigest,
          batch.session.sourceName,
          batch.session.importedAt,
          batch.session.rawInputDigest ?? null,
          batch.session.localLocator ?? null,
        )
      }
      const stored: StoredObjectSummary[] = []
      for (const entry of batch.objects) {
        const ref = assertProtocolObject(entry.object)
        const json = canonicalJson(entry.object)
        const now = new Date().toISOString()
        insertObject.run(ref.digest, ref.objectType, ref.refId, ref.revision ?? null, json, now)
        const existing = existingObject.get(ref.digest) as { canonical_json: string } | undefined
        if (existing?.canonical_json !== json) {
          throw new Error(`digest collision or non-canonical object mismatch: ${ref.digest}`)
        }
        for (const { relation, ref: target } of objectRefs(entry.object)) {
          if (target.digest === ref.digest) continue
          insertLink.run(ref.digest, relation, target.digest, target.objectType, target.refId)
        }
        for (const target of scalarDigestLinks(entry.object)) {
          insertLink.run(
            ref.digest,
            target.relation,
            target.targetDigest,
            target.targetType ?? null,
            target.targetId ?? null,
          )
        }
        if (batch.session !== undefined) {
          linkSession.run(batch.session.sessionDigest, ref.digest, entry.role ?? ref.objectType)
        }
        if (entry.object.objectType === 'experience_revision') {
          deleteSearch.run(ref.digest)
          const experience = entry.object as unknown as ExperienceRevision
          indexNote(experience)
          insertSearch.run(ref.digest, ...searchableExperience(experience))
        }
        stored.push({
          digest: ref.digest,
          objectType: ref.objectType,
          refId: ref.refId,
          ...(ref.revision === undefined ? {} : { revision: ref.revision }),
          storedAt: now,
        })
      }
      return stored
    })
  }

  getByDigest(digest: Digest): JsonRecord | undefined {
    const row = this.#db
      .prepare('SELECT canonical_json FROM objects WHERE digest = ?')
      .get(digest) as { canonical_json: string } | undefined
    return row === undefined ? undefined : (JSON.parse(row.canonical_json) as JsonRecord)
  }

  deleteObjectBody(input: {
    digest: Digest
    reason: string
    deletedAt?: string
  }): LocalDeletionTombstone {
    if (input.reason.trim().length === 0) throw new Error('local deletion reason must not be empty')
    const row = this.#db.prepare('SELECT * FROM objects WHERE digest = ?').get(input.digest) as ObjectRow | undefined
    if (row === undefined) throw new Error(`local object not found: ${input.digest}`)
    const tombstone: LocalDeletionTombstone = {
      digest: row.digest as Digest,
      objectType: row.object_type,
      refId: row.ref_id,
      ...(row.revision === null ? {} : { revision: row.revision }),
      reason: input.reason.trim(),
      deletedAt: input.deletedAt ?? new Date().toISOString(),
    }
    this.#transaction(() => {
      this.#db.prepare(`
        INSERT INTO local_deletion_tombstones(digest, object_type, ref_id, revision, reason, deleted_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(digest) DO UPDATE SET reason = excluded.reason, deleted_at = excluded.deleted_at
      `).run(
        tombstone.digest,
        tombstone.objectType,
        tombstone.refId,
        tombstone.revision ?? null,
        tombstone.reason,
        tombstone.deletedAt,
      )
      this.#db.prepare('DELETE FROM experience_fts WHERE digest = ?').run(tombstone.digest)
      this.#db.prepare('DELETE FROM object_links WHERE target_digest = ?').run(tombstone.digest)
      this.#db.prepare('DELETE FROM objects WHERE digest = ?').run(tombstone.digest)
      this.#db.prepare(`
        DELETE FROM sessions WHERE NOT EXISTS (
          SELECT 1 FROM session_objects WHERE session_objects.session_digest = sessions.session_digest
        )
      `).run()
    })
    // Explicit privacy deletion is a cold path: overwrite deleted cells,
    // truncate the WAL, then rebuild the DB so free pages do not retain body bytes.
    this.#db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    this.#db.exec('VACUUM')
    return tombstone
  }

  listLocalDeletionTombstones(): LocalDeletionTombstone[] {
    const rows = this.#db.prepare(`
      SELECT digest, object_type, ref_id, revision, reason, deleted_at
      FROM local_deletion_tombstones ORDER BY deleted_at, digest
    `).all() as Array<{
      digest: string
      object_type: string
      ref_id: string
      revision: number | null
      reason: string
      deleted_at: string
    }>
    return rows.map((row) => ({
      digest: row.digest as Digest,
      objectType: row.object_type,
      refId: row.ref_id,
      ...(row.revision === null ? {} : { revision: row.revision }),
      reason: row.reason,
      deletedAt: row.deleted_at,
    }))
  }

  listObjects(objectType?: string): StoredObjectSummary[] {
    const rows = (objectType === undefined
      ? this.#db.prepare('SELECT * FROM objects ORDER BY stored_at DESC, object_type, ref_id').all()
      : this.#db
          .prepare('SELECT * FROM objects WHERE object_type = ? ORDER BY stored_at DESC, ref_id')
          .all(objectType)) as unknown as ObjectRow[]
    return rows.map(summary)
  }

  listEpisodes(): StoredEpisodeSummary[] {
    const rows = this.#db.prepare(`
      SELECT digest, object_type, ref_id, revision, canonical_json, stored_at
      FROM objects WHERE object_type = 'task_episode'
      ORDER BY stored_at DESC, ref_id
    `).all() as unknown as ObjectRow[]
    return rows.map((row) => {
      const object = JSON.parse(row.canonical_json) as JsonRecord
      const range = object.eventRange as JsonRecord
      return {
        ...summary(row),
        episodeId: String(object.episodeId),
        outcome: String(object.outcome),
        fromSeq: Number(range.fromSeq),
        toSeq: Number(range.toSeq),
        sessionDigest: object.sessionDigest as Digest,
      }
    })
  }

  recordExperienceReview(input: {
    selector: string
    state: ExperienceReviewState
    reviewerActorId: string
    note?: string
    updatedAt?: string
  }): ExperienceReviewRecord {
    const inspected = this.inspect(input.selector)
    if (inspected === undefined || inspected.summary.objectType !== 'experience_revision') {
      throw new Error(`experience revision not found: ${input.selector}`)
    }
    if (input.reviewerActorId.length === 0) throw new Error('reviewerActorId must not be empty')
    const updatedAt = input.updatedAt ?? new Date().toISOString()
    this.#transaction(() => {
      if (input.state === 'approved_private') {
        const experience = inspected.object as unknown as ExperienceRevision
        if (this.isSupersededNote(experience)) throw new Error('A newer note revision was already approved')
        if (input.note === RETESTED && !this.localNoteWarnings(experience).includes('local-retest-required')) {
          throw new Error('Retest applies only to a changed strategy with an earlier adverse report')
        }
      }
      this.#db.prepare(`
        INSERT INTO experience_review_events(object_digest, state, reviewer_actor_id, note, updated_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(
        inspected.summary.digest,
        input.state,
        input.reviewerActorId,
        input.note ?? null,
        updatedAt,
      )
      this.#db.prepare(`
        INSERT INTO experience_reviews(object_digest, state, reviewer_actor_id, note, updated_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(object_digest) DO UPDATE SET
          state = excluded.state,
          reviewer_actor_id = excluded.reviewer_actor_id,
          note = excluded.note,
          updated_at = excluded.updated_at
      `).run(
        inspected.summary.digest,
        input.state,
        input.reviewerActorId,
        input.note ?? null,
        updatedAt,
      )
    })
    return {
      objectDigest: inspected.summary.digest,
      state: input.state,
      reviewerActorId: input.reviewerActorId,
      ...(input.note === undefined ? {} : { note: input.note }),
      updatedAt,
    }
  }

  // A read fingerprint permits delayed local feedback only. No content or grant is retained.
  rememberPeerRead(refHash: Digest) {
    this.#db.prepare('INSERT OR IGNORE INTO local_peer_reads(ref_hash) VALUES (?)').run(refHash)
  }

  hasPeerRead(refHash: Digest) {
    return !!this.#db.prepare('SELECT 1 FROM local_peer_reads WHERE ref_hash = ?').get(refHash)
  }

  feedbackById(...ids: string[]): FeedbackEvent[] {
    if (!ids.length) return []
    return this.#db.prepare(`
      SELECT canonical_json FROM objects WHERE object_type = 'feedback'
        AND ref_id IN (${ids.map(() => '?').join(',')})
    `).all(...ids).map(row => JSON.parse(String(row.canonical_json)))
  }

  // Look up all versions of a receipt using its stable AEXP reference ID.
  // Call from the conditional append transaction to serialize concurrent reports.
  feedbackForReceipt(revision: Digest, injectionId: string, markerPrefix: string): FeedbackEvent[] {
    return this.#db.prepare(`
      SELECT canonical_json FROM objects WHERE object_type = 'feedback'
        AND json_extract(canonical_json, '$.experienceRef.digest') = ?
        AND json_extract(canonical_json, '$.sharingScope') = 'local'
        AND EXISTS (
          SELECT 1 FROM json_each(objects.canonical_json, '$.reasonCodes') AS marker
          JOIN objects AS receipt ON marker.value = ? || receipt.digest
          WHERE receipt.object_type = 'context_injection_observation' AND receipt.ref_id = ?
        )
    `).all(revision, markerPrefix, injectionId).map(row => JSON.parse(String(row.canonical_json)))
  }

  *feedbackEvents(): Iterable<FeedbackEvent> {
    const statement = this.#db.prepare("SELECT canonical_json FROM objects WHERE object_type = 'feedback'")
    for (const row of statement.iterate()) yield JSON.parse(String(row.canonical_json))
  }

  localFeedbackFor(digest: Digest): FeedbackEvent[] {
    return this.#db.prepare(`
      SELECT canonical_json FROM objects WHERE object_type = 'feedback'
        AND json_extract(canonical_json, '$.experienceRef.digest') = ?
        AND json_extract(canonical_json, '$.sharingScope') = 'local'
    `).all(digest).map(row => JSON.parse(String(row.canonical_json)))
  }

  // Metadata-only revisions share their learning trace. Probe the note identity
  // and then each feedback digest, never the full feedback history. Unary +
  // removes TEXT affinity so SQLite can use the json_extract expression index.
  localNoteFeedback(experience: ExperienceRevision): FeedbackEvent[] {
    const trace = experience.evidenceRefs[0]
    if (experience.revision === 1 || trace?.objectType !== 'trace_evidence') {
      return this.localFeedbackFor(experience.digest).filter(({ experienceRef: ref }) =>
        ref.experienceId === experience.experienceId && ref.revision === experience.revision)
    }
    return this.#db.prepare(`
      SELECT f.canonical_json FROM objects n CROSS JOIN local_note_keys k CROSS JOIN objects f
      WHERE n.ref_id = ? AND n.object_type = 'experience_revision' AND n.revision <= ?
        AND k.digest = n.digest AND k.strategy_key = (SELECT strategy_key FROM local_note_keys WHERE digest = ?)
        AND json_extract(n.canonical_json, '$.evidenceRefs[0].objectType') = 'trace_evidence'
        AND json_extract(n.canonical_json, '$.evidenceRefs[0].digest') = ?
        AND json_extract(n.canonical_json, '$.evidenceRefs[0].refId') = ?
        AND f.object_type = 'feedback' AND json_extract(f.canonical_json, '$.experienceRef.digest') = +n.digest
        AND json_extract(f.canonical_json, '$.experienceRef.experienceId') = n.ref_id
        AND json_extract(f.canonical_json, '$.experienceRef.revision') = n.revision
        AND json_extract(f.canonical_json, '$.sharingScope') = 'local'
    `).all(experience.experienceId, experience.revision, experience.digest, trace.digest, trace.refId)
      .map(row => JSON.parse(String(row.canonical_json)))
  }

  /** Exact-revision lookup for existing callers. For revision history use localNoteWarnings. */
  hasAdverseLocalFeedback(ref: { digest: Digest; experienceId: string; revision: number }): boolean {
    return this.#db.prepare(`
      SELECT 1 FROM objects WHERE object_type = 'feedback'
        AND json_extract(canonical_json, '$.experienceRef.digest') = ?
        AND json_extract(canonical_json, '$.experienceRef.experienceId') = ?
        AND json_extract(canonical_json, '$.experienceRef.revision') = ?
        AND json_extract(canonical_json, '$.sharingScope') = 'local'
        AND (json_extract(canonical_json, '$.decision') = 'rolled_back'
          OR json_extract(canonical_json, '$.outcome') = 'harmful')
      LIMIT 1
    `).get(ref.digest, ref.experienceId, ref.revision) !== undefined
  }

  latestLocalNote(strategyKey: string, options?: { preferReviewed?: boolean }) {
    return latestNote(this.#db, strategyKey, options?.preferReviewed)
  }

  localLearningSupport(experience: ExperienceRevision) {
    return localLearningSupport(this.#db, experience)
  }

  localLearningSources(experience: ExperienceRevision) {
    return localLearningSources(this.#db, experience)
  }

  recordLocalLearningSource(experience: ExperienceRevision, source: LocalLearningSource) {
    return this.#transaction(() => addLearningSource(this.#db, experience, source))
  }

  // A receiver's own rollback survives a fresh invitation or a title change.
  // Feedback sent by someone else has team scope and cannot trigger this veto.
  hasAdversePeerFeedback(strategyKey: Digest) {
    return hasAdversePeerFeedback(this.#db, strategyKey)
  }

  isSupersededNote(experience: ExperienceRevision) {
    return supersededNote(this.#db, experience)
  }

  localNoteWarnings(experience: ExperienceRevision) {
    return noteWarnings(this.#db, experience)
  }

  getExperienceReview(selector: string): ExperienceReviewRecord | undefined {
    const inspected = this.inspect(selector)
    if (inspected === undefined || inspected.summary.objectType !== 'experience_revision') return undefined
    const row = this.#db.prepare(`
      SELECT object_digest, state, reviewer_actor_id, note, updated_at
      FROM experience_reviews WHERE object_digest = ?
    `).get(inspected.summary.digest) as ExperienceReviewRow | undefined
    if (row === undefined) return undefined
    return {
      objectDigest: row.object_digest as Digest,
      state: row.state,
      reviewerActorId: row.reviewer_actor_id,
      ...(row.note === null ? {} : { note: row.note }),
      updatedAt: row.updated_at,
    }
  }

  listExperienceReviewEvents(selector: string): ExperienceReviewEvent[] {
    const inspected = this.inspect(selector)
    if (inspected === undefined || inspected.summary.objectType !== 'experience_revision') return []
    const rows = this.#db.prepare(`
      SELECT event_id, object_digest, state, reviewer_actor_id, note, updated_at
      FROM experience_review_events WHERE object_digest = ? ORDER BY event_id
    `).all(inspected.summary.digest) as unknown as ExperienceReviewEventRow[]
    return rows.map((row) => ({
      eventId: row.event_id,
      objectDigest: row.object_digest as Digest,
      state: row.state,
      reviewerActorId: row.reviewer_actor_id,
      ...(row.note === null ? {} : { note: row.note }),
      updatedAt: row.updated_at,
    }))
  }

  searchExperiences(query: string, limit = 3, offset = 0, secondaryQuery?: string): LocalExperienceSearchHit[] {
    if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('invalid search offset')
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      throw new Error('experience search limit must be an integer between 1 and 100')
    }
    const match = localQuery(query, secondaryQuery)
    if (match === null) return []
    const rows = (match === undefined
      ? this.#db.prepare(`
          SELECT o.digest, o.ref_id, o.revision, o.canonical_json,
                 r.state, 0 AS score
          FROM objects o
          LEFT JOIN experience_reviews r ON r.object_digest = o.digest
          WHERE o.object_type = 'experience_revision'
            AND ${SEARCHABLE_REVISION}
            AND COALESCE(r.state, 'draft') <> 'rejected'
          ORDER BY o.stored_at DESC, o.digest LIMIT ? OFFSET ?
        `).all(limit, offset)
      : this.#db.prepare(`
          SELECT o.digest, o.ref_id, o.revision, o.canonical_json,
                 r.state, hits.score, hits.primary_hit, hits.secondary_hit
          FROM (${match.sql}) hits
          JOIN experience_fts ON experience_fts.rowid = hits.hit
          JOIN objects o ON o.digest = experience_fts.digest
          LEFT JOIN experience_reviews r ON r.object_digest = o.digest
          WHERE ${SEARCHABLE_REVISION}
            AND COALESCE(r.state, 'draft') <> 'rejected'
          ORDER BY (hits.primary_hit > 0) DESC, (hits.secondary_hit > 0) DESC,
                   hits.primary_hit DESC, hits.secondary_hit DESC,
                   hits.score, o.revision DESC, o.digest LIMIT ? OFFSET ?
        `).all(...match.params, limit, offset)) as unknown as ExperienceSearchRow[]
    return rows.map((row) => {
      const object = JSON.parse(row.canonical_json) as JsonRecord
      return {
        digest: row.digest as Digest,
        experienceId: row.ref_id,
        revision: row.revision,
        title: String(object.title),
        summary: String(object.summary),
        state: row.state ?? 'draft',
        score: row.score,
        ...(match && { lexicalMatch: match.explanation(row.primary_hit, row.secondary_hit) }),
      }
    })
  }

  inspect(selector: string): InspectedObject | undefined {
    const row = (selector.startsWith('sha256:')
      ? this.#db.prepare('SELECT * FROM objects WHERE digest = ?').get(selector)
      : this.#db
          .prepare('SELECT * FROM objects WHERE ref_id = ? ORDER BY revision DESC LIMIT 1')
          .get(selector)) as ObjectRow | undefined
    if (row === undefined) return undefined
    const outgoingRows = this.#db
      .prepare('SELECT relation, target_digest, target_type, target_id FROM object_links WHERE source_digest = ? ORDER BY relation, target_digest')
      .all(row.digest) as unknown as LinkRow[]
    const incomingRows = this.#db.prepare(`
      SELECT l.relation, l.target_digest, l.target_type, l.target_id,
             l.source_digest, o.object_type AS source_type, o.ref_id AS source_id
      FROM object_links l JOIN objects o ON o.digest = l.source_digest
      WHERE l.target_digest = ? ORDER BY o.object_type, o.ref_id, l.relation
    `).all(row.digest) as unknown as IncomingLinkRow[]
    const sessions = this.#db.prepare(`
      SELECT session_digest, role FROM session_objects WHERE object_digest = ? ORDER BY session_digest, role
    `).all(row.digest) as Array<{ session_digest: string; role: string }>
    return {
      object: JSON.parse(row.canonical_json) as JsonRecord,
      summary: summary(row),
      outgoing: outgoingRows.map((link) => ({
        relation: link.relation,
        targetDigest: link.target_digest as Digest,
        ...(link.target_type === null ? {} : { targetType: link.target_type }),
        ...(link.target_id === null ? {} : { targetId: link.target_id }),
      })),
      incoming: incomingRows.map((link) => ({
        relation: link.relation,
        targetDigest: link.target_digest as Digest,
        ...(link.target_type === null ? {} : { targetType: link.target_type }),
        ...(link.target_id === null ? {} : { targetId: link.target_id }),
        sourceDigest: link.source_digest as Digest,
        sourceType: link.source_type,
        sourceId: link.source_id,
      })),
      sessions: sessions.map((session) => ({
        sessionDigest: session.session_digest as Digest,
        role: session.role,
      })),
    }
  }
}

export * from './retrieval.js'
