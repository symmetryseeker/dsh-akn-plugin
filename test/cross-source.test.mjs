import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, test } from 'node:test'
import { build } from 'esbuild'

const dir = mkdtempSync(join(tmpdir(), 'aen-cross-source-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const bundle = join(dir, 'fixture.cjs')
await build({
  define: { 'import.meta.url': JSON.stringify(import.meta.url) },
  stdin: { contents: `
    export { LocalEvidenceStore, RETESTED, noteStrategyKey, searchLocalExperiences } from '@aen/local-store'
    export { createFeedbackEvent, createContextPlan, createTaskCapsule, decideReuse } from '@aen/client'
    export { recordNote } from './apps/aen/src/notes.ts'
    export { peerRef } from './apps/aen/src/peer-wire.ts'
    export { PeerReader } from './apps/aen/src/peer.ts'
    export { capabilitySelectors } from './apps/mcp/src/note-input.ts'
  `, resolveDir: process.cwd() },
  tsconfig: 'tsconfig.json', platform: 'node', target: 'node22', format: 'cjs', bundle: true, outfile: bundle,
})
const { LocalEvidenceStore, RETESTED, noteStrategyKey, searchLocalExperiences, createFeedbackEvent,
  createContextPlan, createTaskCapsule, decideReuse, recordNote, peerRef, PeerReader, capabilitySelectors,
} = createRequire(import.meta.url)(bundle)

const { tags, ...note } = JSON.parse(readFileSync('examples/timeout.json', 'utf8'))
const lesson = { ...note, title: '提交超时后核对状态', conditions: [], checks: [] }
const peer = peerRef(lesson)
const request = { task: { taxonomy: [note.family], riskClass: note.riskClass }, query: '超时',
  context: { capabilities: capabilitySelectors(note.requiredCapabilities) } }

function receiver(t) {
  const store = new LocalEvidenceStore(':memory:')
  t.after(() => store.close())
  const draft = changes => store.getByDigest(recordNote(store, { ...note, ...changes }))
  const approve = (e, extra) => store.recordExperienceReview({
    selector: e.digest, state: 'approved_private', reviewerActorId: 'urn:aen:operator', ...extra,
  })
  const report = (experienceRef, fields) => store.putBatch({ objects: [
    { object: createFeedbackEvent({ experienceRef, decision: 'rolled_back', ...fields }) },
  ] })
  return { store, draft, approve, report }
}

test('receiver rollback of a peer strategy blocks its private copy until changed and retested', t => {
  const { store, draft, approve, report } = receiver(t)
  report(peer)
  const copy = draft({ tags: ['private'] })
  approve(copy)
  assert.deepEqual(store.localNoteWarnings(copy), ['local-rollback-or-harm'])
  assert.throws(() => approve(copy, { note: RETESTED }), /changed strategy/)
  const { cards } = searchLocalExperiences(store, request)
  assert.equal(cards[0].digest, copy.digest)
  assert.equal(cards[0].compatibility, 'unknown')
  assert.equal(decideReuse(cards[0]).decision, 'reject')
  const capsule = createTaskCapsule({ ...request.task, abstractIntent: request.query,
    constraints: [], acceptanceTraits: [], omittedSensitiveFields: ['rawPrompt'] })
  assert.deepEqual(createContextPlan(capsule, cards, { estimatedMaxTokens: 4096 }).selections, [])

  const edited = draft({ title: '超时处理', tags: ['new'], supersedes: copy.digest })
  approve(edited)
  assert.deepEqual(store.localNoteWarnings(edited), ['local-rollback-or-harm'])
  const fixed = draft({ strategy: '交给人工核实处理结果。', supersedes: edited.digest })
  approve(fixed)
  assert.deepEqual(store.localNoteWarnings(fixed), ['local-retest-required'])
  approve(fixed, { note: RETESTED, updatedAt: new Date(Date.now() + 1).toISOString() })
  assert.deepEqual(store.localNoteWarnings(fixed), [])
  assert.ok(store.hasAdversePeerFeedback(noteStrategyKey(lesson)))
})

test('only exact peer references and local negative reports count within a strategy scope', t => {
  const { store, draft, report } = receiver(t)
  const local = draft()
  report(peer, { sharingScope: 'team' })
  report(peer, { sharingScope: 'public_aggregate' })
  report(peer, { decision: 'viewed', outcome: 'helpful' })
  report({ ...peer, revision: 2 })
  report({ ...peer, digest: local.digest })
  report({ ...peer, experienceId: peer.experienceId + ':extra' })
  assert.deepEqual(store.localNoteWarnings(local), [])
  assert.equal(store.hasAdversePeerFeedback(noteStrategyKey(lesson)), false)
  report(peer, { decision: 'viewed', outcome: 'harmful' })
  assert.deepEqual(store.localNoteWarnings(local), ['local-rollback-or-harm'])
  for (const change of [{ family: 'data-analysis' }, { requiredCapabilities: ['other.read'] },
    { strategy: '人工确认超时结果。' }, { avoid: '状态不明则停止。' }, { riskClass: 'reversible_write' }]) {
    assert.deepEqual(store.localNoteWarnings(draft(change)), [])
  }
})

test('a private rollback also blocks the corresponding peer projection and subsequent reads', async t => {
  const { store, draft, approve, report } = receiver(t)
  const local = draft()
  approve(local)
  const server = createServer((req, res) => res.end(JSON.stringify(lesson)))
  t.after(() => server.close())
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const invite = join(dir, 'invite.json')
  writeFileSync(invite, JSON.stringify({ port: server.address().port, token: '1'.repeat(64),
    expires: Date.now() + 60000, digest: peer.digest }))
  const reader = new PeerReader(store, invite)
  assert.equal((await reader.search(request)).cards[0].digest, peer.digest)
  report(local, { sharingScope: 'team' })
  assert.ok((await reader.read(peer, ['recipe'])).sections.recipe)
  report(local)
  await assert.rejects(reader.read(peer, ['recipe']))
  assert.deepEqual(await reader.search(request), { cards: [], route: 'blocked' })
})

test('v5 peer rollbacks are indexed on upgrade without rewriting private revisions', () => {
  const path = join(dir, 'legacy.sqlite')
  const original = new LocalEvidenceStore(path)
  let digest
  try {
    digest = recordNote(original, note)
    original.putBatch({ objects: [{ object: createFeedbackEvent({ experienceRef: peer, decision: 'rolled_back' }) }] })
  } finally { original.close() }
  const legacy = new DatabaseSync(path)
  try {
    legacy.exec('DROP TABLE local_peer_reads; DROP INDEX feedback_peer_strategy_idx; PRAGMA user_version = 5')
  } finally { legacy.close() }
  const upgraded = new LocalEvidenceStore(path)
  try {
    const copy = upgraded.getByDigest(digest)
    assert.deepEqual(upgraded.localNoteWarnings(copy), ['local-rollback-or-harm'])
    assert.ok(!copy.governance.safetyLabels.includes('local-rollback-or-harm'))
    assert.equal(upgraded.listObjects('feedback').length, 1)
  } finally { upgraded.close() }
})
