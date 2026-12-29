import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { build } from 'esbuild'
import { LocalKnowledgeDirectory } from '../dist/client.js'

const dir = mkdtempSync(join(tmpdir(), 'aen-directory-'))
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 4 }))
const bundle = join(dir, 'fixture.cjs')
await build({
  define: { 'import.meta.url': JSON.stringify(import.meta.url) },
  stdin: { contents: `
    export { LocalEvidenceStore } from '@aen/local-store'
    export { finalizeProtocolObject, generateNodeKeyPair, sha256, toObjectRef } from '@aen/protocol'
    export { createRevocationContribution } from '@aen/promotion'
  `, resolveDir: process.cwd() },
  tsconfig: 'tsconfig.json', platform: 'node', target: 'node22', format: 'cjs', bundle: true, outfile: bundle,
})
const {
  LocalEvidenceStore, finalizeProtocolObject: finalize, toObjectRef: ref,
  generateNodeKeyPair, createRevocationContribution, sha256,
} = createRequire(import.meta.url)(bundle)
const { digest, ...base } = JSON.parse(readFileSync('test/fixtures/aexp-20260820/experience_revision.json', 'utf8'))
const createdAt = '2024-01-01T00:00:00Z'
const protocolVersion = '0.1'
const redaction = base.governance.redactionReport

function source(id) {
  const episodeId = 'episode-' + id
  const report = finalize({
    protocolVersion, objectType: 'evidence_gap_report', reportId: 'report-' + id, episodeId,
    missing: [], conflicts: [], maximumEvidenceLevel: 'H0', generatedAt: createdAt,
  })
  const sessionDigest = sha256('session-' + id)
  const eventRange = { fromSeq: 0, toSeq: 1 }
  const episode = finalize({
    protocolVersion, objectType: 'task_episode', episodeId, sessionDigest, eventRange,
    task: base.task, boundaryReasons: ['fixture'], outcome: 'success', evidenceGapReportRef: ref(report),
  })
  const trace = finalize({
    protocolVersion, objectType: 'trace_evidence', evidenceId: 'trace-' + id, eventRange,
    episodeDigest: episode.digest, excerpts: [], disclosure: 'digest_only', redaction,
    source: { sessionDigest, harness: 'fixture', schemaNamespace: 'urn:aen:test', mappingProfile: 'local', mappingVersion: '1' },
  })
  return { report, episode, trace }
}
function revision(id, trace, parents = [], update = () => {}) {
  const body = structuredClone(base)
  Object.assign(body, { experienceId: id, createdAt, title: id, outOfScopeUses: ['exclude-' + id] })
  body.claims[0].statement = 'statement-' + id
  body.claims[0].supportingEvidenceRefs = [ref(trace)]
  body.evidenceRefs = [ref(trace)]
  body.relations = parents.map(p => ({ type: 'derived_from', target: ref(p) }))
  update(body)
  return finalize(body)
}
const put = (store, objects) => store.putBatch({ objects: objects.map(object => ({ object })) })
function review(store, rev, state = 'approved_private') {
  store.recordExperienceReview({ selector: rev.digest, state, reviewerActorId: 'urn:fixture:reviewer' })
}
function revoke(store, target) {
  const { revocation } = createRevocationContribution(target, {
    actor: base.publisher, reasonCode: 'author_request', key: generateNodeKeyPair('urn:test:local'), createdAt,
  })
  put(store, [revocation])
  return revocation
}

function setup(t, name, updateRoot) {
  const path = join(dir, name + '.sqlite')
  const store = new LocalEvidenceStore(path)
  t.after(() => store.close())
  const a = source('a'), b = source('b')
  const root = revision('root', a.trace, [], updateRoot)
  const left = revision('left', b.trace, [root])
  const right = revision('right', b.trace, [root])
  const joined = revision('joined', b.trace, [left, right])
  const other = revision('other', b.trace)
  const revisions = [root, left, right, joined, other]
  const all = [...Object.values(a), ...Object.values(b), ...revisions]
  put(store, all)
  for (const r of revisions) review(store, r)
  const directory = new LocalKnowledgeDirectory(store)
  const access = {
    scopeDigest: sha256('scope'), receiverDigest: sha256('viewer'), policyDigest: sha256('policy'), maxDepth: 'L1',
    roots: new Set(revisions.map(r => r.digest)), readable: new Set(all.map(r => r.digest)),
  }
  const read = (level = 'L1', grant = access) => directory.read(grant, level)
  return { path, store, access, read, root, left, right, joined, other, a, b, revisions }
}
const listed = items => items.map(item => item.ref.revisionDigest).sort()

test('all 32 grants on a diamond graph agree with explicit ancestry and isolate both directory levels', t => {
  const { access, read, revisions } = setup(t, 'grants')
  const required = [1, 3, 5, 15, 16]
  for (let mask = 0; mask < 32; mask++) {
    const readable = new Set(access.readable)
    revisions.forEach((r, i) => { if (!(mask & (1 << i))) readable.delete(r.digest) })
    const grant = { ...access, readable, receiverDigest: sha256('viewer-' + (mask % 2)) }
    const expected = revisions.filter((_, i) => (mask & required[i]) === required[i])
    assert.deepEqual(listed(read('L1', grant)), expected.map(r => r.digest).sort())
    const summary = read('L0', grant)
    if (!expected.length) assert.deepEqual(summary, [])
    else {
      assert.equal(summary[0].claims, expected.length)
      assert.deepEqual(summary[0].exclusions, expected.map(r => r.outOfScopeUses[0]).sort())
    }
  }
  const view = read()
  view[0].statement = 'mutated'
  assert.ok(!JSON.stringify(read()).includes('mutated'))
  assert.throws(() => read('L2'))
})

test('a depth downgrade cannot reuse a detailed view or disclose unlisted ancestors', t => {
  const { read, access, joined } = setup(t, 'depth')
  assert.equal(read().length, 5)
  const restricted = { ...access, maxDepth: 'L0' }
  assert.throws(() => read('L1', restricted))
  const summary = read('L0', restricted)
  assert.equal(summary[0].claims, 5)
  assert.doesNotMatch(JSON.stringify(summary), /statement-|sha256:|claimId/)
  assert.throws(() => read('L1', restricted))
  const partition = { ...restricted, roots: new Set([joined.digest]), scopeDigest: sha256('second') }
  assert.deepEqual(read('L0', partition)[0].exclusions, ['exclude-joined'])
  assert.deepEqual(read('L0', { ...partition, readable: new Set() }), [])
  assert.throws(() => read('L0', { ...access, maxDepth: undefined }))
})

test('another connection revokes the common source, invalidating both cached levels without suppressing unrelated work', t => {
  const { path, read, other, root, access, joined } = setup(t, 'revoke')
  assert.equal(read('L0')[0].claims, 5)
  assert.equal(read().length, 5)
  const writer = new LocalEvidenceStore(path)
  t.after(() => writer.close())
  revoke(writer, root)
  assert.deepEqual(listed(read()), [other.digest])
  assert.deepEqual(read('L0')[0].exclusions, ['exclude-other'])
  assert.deepEqual(read('L0', { ...access, roots: new Set([joined.digest]) }), [])
  assert.ok(!JSON.stringify(read()).includes(root.digest))
})

test('deletion cannot erase a dependency edge or restore a deleted source through reimport', t => {
  const { store, read, a, other } = setup(t, 'delete')
  assert.equal(read().length, 5)
  store.deleteObjectBody({ digest: a.episode.digest, reason: 'synthetic fixture' })
  assert.deepEqual(listed(read()), [other.digest])
  put(store, [a.episode])
  assert.deepEqual(listed(read()), [other.digest])
})

test('a revoked trace used only by the negative half of a case suppresses its entire branch', t => {
  const { store, access, read, a, b, other } = setup(t, 'case')
  const pair = {
    caseId: 'pos', contextSummary: 'online', actionSummary: 'check', outcomeSummary: 'done',
    traceEvidenceRefs: [ref(b.trace)], redaction,
  }
  const parent = revision('pair', b.trace, [], r => {
    r.cases = [{ positive: pair, difference: 'offline',
      negative: { ...pair, caseId: 'neg', outcomeSummary: 'no signal', traceEvidenceRefs: [ref(a.trace)] } }]
  })
  const child = revision('derived', b.trace, [parent])
  put(store, [parent, child])
  for (const item of [parent, child]) {
    access.readable.add(item.digest)
    review(store, item)
  }
  access.roots = new Set([parent.digest, child.digest, other.digest])
  assert.equal(read('L0')[0].hasCounterexample, true)
  assert.deepEqual(read().flatMap(entry => entry.counterexamples), ['no signal'])
  const onlyChild = { ...access, roots: new Set([child.digest]) }
  assert.equal(read('L0', onlyChild)[0].hasCounterexample, true)
  assert.doesNotMatch(JSON.stringify(read('L0', onlyChild)), /no signal|exclude-pair/)
  assert.deepEqual(read('L1', onlyChild)[0].counterexamples, [])
  revoke(store, a.trace)
  assert.deepEqual(listed(read()), [other.digest])
  assert.equal(read('L0')[0].hasCounterexample, false)
})

test('losing a denial record cannot reopen its target or serve a previously warmed view', t => {
  const { read, store, root, other } = setup(t, 'denial')
  assert.equal(read().length, 5)
  const notice = revoke(store, root)
  assert.deepEqual(listed(read()), [other.digest])
  store.deleteObjectBody({ digest: notice.digest, reason: 'synthetic incomplete control history' })
  assert.throws(() => read('L0'), /Incomplete directory governance/)
  put(store, [notice])
  assert.deepEqual(listed(read()), [other.digest])
})

test('expiry, review and unresolved disputes propagate through a non-listed ancestor', t => {
  const deadline = '2030-01-01T00:00:00Z'
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(deadline) - 1 })
  const { access, read, root, joined, other, store } = setup(t, 'time', r => { r.claims[0].scope.expiresAt = deadline })
  access.roots = new Set([joined.digest, other.digest])
  assert.equal(read().length, 2)
  review(store, root, 'rejected')
  assert.deepEqual(listed(read()), [other.digest])
  review(store, root)
  assert.equal(read().length, 2)
  t.mock.timers.tick(1)
  assert.deepEqual(listed(read()), [other.digest])
  put(store, [finalize({
    protocolVersion, objectType: 'contention', contentionId: 'conflict',
    claimRef: { experienceRef: ref(other), claimId: other.claims[0].claimId },
    supporting: [], contradicting: other.evidenceRefs, openedAt: deadline,
  })])
  assert.deepEqual(read('L0'), [])
})

test('mismatched reference identity and a missing counterexample cannot be hidden by a valid direct trace', t => {
  const { store, access, read, root, a, b } = setup(t, 'negative')
  const wrong = revision('wrong', b.trace, [root], r => { r.relations[0].target.revision = 2 })
  const conflicted = revision('conflicted', b.trace, [], r => {
    r.claims[0].contradictingEvidenceRefs = [ref(a.trace)]
    r.kind = 'negative_result'
  })
  put(store, [wrong, conflicted])
  access.roots = new Set([wrong.digest, conflicted.digest])
  for (const item of [wrong, conflicted]) access.readable.add(item.digest)
  assert.deepEqual(read('L0'), [])
  review(store, wrong)
  review(store, conflicted)
  assert.deepEqual(listed(read()), [conflicted.digest])
  const summary = read('L0')[0]
  assert.equal(summary.hasConflict, true)
  assert.equal(summary.hasCounterexample, true)
  assert.equal(read()[0].declaredLevel, 'H0')
  access.readable.delete(a.trace.digest)
  assert.deepEqual(read('L0'), [])
  assert.deepEqual(read(), [])
})
