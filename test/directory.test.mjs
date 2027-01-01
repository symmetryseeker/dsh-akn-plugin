import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, test } from 'node:test'
import { build } from 'esbuild'
import {
  evidenceChallengeDigest, prepareEvidenceChallenge,
  actionReviewDigest, prepareActionReview, compareActionEffects,
  LocalKnowledgeDirectory, createContextPlan, createTaskCapsule, prepareDirectoryEvidence, decideTaskSubscription,
  recommendationDecisionDigest, auditRecommendationLifecycle, auditStoredRecommendation, reserveTaskSubscription,
  reviewTaskSubscriptions, assessPairedRoute, pairedRouteDigest, reviewPairedRetest, createFeedbackEvent, withMeasurement,
} from '../dist/client.js'

const dir = mkdtempSync(join(tmpdir(), 'aen-directory-'))
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 4 }))
const bundle = join(dir, 'fixture.cjs')
await build({
  define: { 'import.meta.url': JSON.stringify(import.meta.url) },
  stdin: { contents: `
    export { LocalEvidenceStore } from '@aen/local-store'
    export { canonicalJson, finalizeProtocolObject, generateNodeKeyPair, sha256, toObjectRef } from '@aen/protocol'
    export { createRevocationContribution } from '@aen/promotion'
  `, resolveDir: process.cwd() },
  tsconfig: 'tsconfig.json', platform: 'node', target: 'node22', format: 'cjs', bundle: true, outfile: bundle,
})
const {
  LocalEvidenceStore, finalizeProtocolObject: finalize, toObjectRef: ref,
  generateNodeKeyPair, createRevocationContribution, sha256, canonicalJson,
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

function evidenceFixture(s, r = s.joined, options = {}) {
  const capsule = createTaskCapsule({
    taxonomy: ['x'], abstractIntent: 'check status', constraints: [], acceptanceTraits: [],
    riskClass: 'read_only', omittedSensitiveFields: ['rawPrompt'], ...options.capsule,
  })
  const row = s.read().find(x => x.ref.revisionDigest === r.digest)
  const card = {
    ...row.experienceRef, title: r.title, summary: r.summary,
    intendedUseSummary: ['fixture'], outOfScopeSummary: [], knownFailureSummary: [], safetyLabels: [],
    sourceSummary: 'fixture', taskFamilies: ['x'], scoreExplanation: ['Matched'],
    compatibility: 'compatible', maxEvidenceLevel: row.declaredLevel,
    availableSections: ['card', 'evidence', ...(r.cases ? ['cases'] : []), ...(r.recipe ? ['recipe'] : [])],
    estimatedSectionTokens: { card: 2048, cases: 2048, evidence: 2048, recipe: 2048 },
    ...(r.cases && { negativeCaseSummary: 'retained' }),
  }
  const plan = createContextPlan(capsule, [card], {
    estimatedMaxTokens: 10000, policyDigest: s.access.policyDigest,
  })
  const input = { scopeDigest: s.access.scopeDigest, receiverDigest: s.access.receiverDigest, claim: row.ref, plan, capsule }
  const grant = {
    ...s.access, maxDepth: 'L2', claimId: row.ref.claimId, planDigest: plan.digest,
    allowedSections: new Set(card.availableSections), excerptDigests: new Set(),
    maxBytes: 50000, estimatedMaxTokens: 10000, expiresAtMs: Date.now() + 60000, ...options.access,
  }
  const prepare = (current = () => grant) => prepareDirectoryEvidence(s.store, input, current)
  return { input, grant, prepare }
}

function withPlan(s, fixture, update) {
  const { digest, ...body } = structuredClone(fixture.input.plan)
  update(body, body.selections[0])
  const plan = finalize(body)
  return prepareDirectoryEvidence(s.store, { ...fixture.input, plan }, () => ({ ...fixture.grant, planDigest: plan.digest }))
}

test('L2 rechecks a withdrawn ancestor both before preflight and before releasing evidence', t => {
  const s = setup(t, 'l2-withdraw')
  const f = evidenceFixture(s)
  const other = evidenceFixture(s, s.other).prepare()
  const preview = f.prepare()
  assert.equal(preview.read().experienceRef.digest, s.joined.digest)
  assert.doesNotMatch(JSON.stringify(preview), /statement-|exclude-|sections|claimId/)
  const writer = new LocalEvidenceStore(s.path)
  t.after(() => writer.close())
  revoke(writer, s.root)
  assert.equal(preview.read(), null)
  assert.equal(f.prepare(), null)
  assert.equal(other.read().experienceRef.digest, s.other.digest)
})

test('the same preview cannot outlive its grant, scope, policy, task, ancestor or section permissions', t => {
  const s = setup(t, 'l2-grants')
  const f = evidenceFixture(s)
  let live = f.grant
  const preview = f.prepare(() => live)
  const readable = new Set(live.readable)
  readable.delete(s.a.trace.digest)
  for (const change of [
    { maxDepth: 'L1' }, { claimId: 'another' }, { scopeDigest: sha256('other') },
    { receiverDigest: sha256('next') }, { policyDigest: sha256('later') }, { planDigest: sha256('swapped') },
    { roots: new Set() }, { readable }, { expiresAtMs: 0 }, { allowedSections: new Set(['card']) },
    { maxBytes: preview.bytes - 1 }, { estimatedMaxTokens: preview.estimatedTokens - 1 },
  ]) {
    live = { ...f.grant, ...change }
    assert.equal(preview.read(), null)
    assert.equal(f.prepare(() => live), null)
  }
  live = null
  assert.equal(preview.read(), null)
  live = f.grant
  f.input.plan.selections[0].experienceRef.revision++
  assert.equal(f.prepare(), null)
  assert.equal(preview.read().experienceRef.revision, 1)
  assert.equal(withPlan(s, evidenceFixture(s), (_, sel) => { sel.experienceRef.revision++ }), null)
  assert.equal(withPlan(s, evidenceFixture(s), p => { p.taskCapsuleDigest = sha256('other') }), null)
  assert.equal(withPlan(s, evidenceFixture(s), p => { p.extensions['https://aen.dev/extensions/aen/context-purpose'] = 'adopt' }), null)
})

test('L2 respects exact task expiry, inherited exclusions, risk and unknown environment selectors', t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2029-01-01T00:00:00Z') })
  const s = setup(t, 'l2-time')
  const preview = evidenceFixture(s, s.joined, { capsule: { ttlSeconds: 1 } }).prepare()
  assert.ok(preview.read())
  t.mock.timers.tick(1000)
  assert.equal(preview.read(), null)
  for (const capsule of [
    { taxonomy: ['other'] }, { abstractIntent: 'EXCLUDE-root.' }, { riskClass: 'external_write' },
    { modelSelector: { path: 'model.modelId', operator: 'equals', value: 'required' } },
  ]) assert.equal(evidenceFixture(s, s.joined, { capsule }).prepare(), null)
  const unknown = setup(t, 'l2-scope', r => {
    r.applicability.environmentSelectors = [{ path: 'environment.os.family', operator: 'equals', value: 'linux' }]
  })
  assert.equal(evidenceFixture(unknown).prepare(), null)
  const f = evidenceFixture(unknown, unknown.joined, { access: { context: { environment: { os: { family: 'linux' } } } } })
  const checked = f.prepare()
  assert.ok(checked.read())
  f.grant.context.environment.os.family = 'other'
  assert.equal(checked.read(), null)
})

test('L2 admits only separately permitted reviewed trace excerpts, never the source envelope', t => {
  const s = setup(t, 'l2-evidence')
  const { digest, ...trace } = s.a.trace
  function add(id, reviewed) {
    const evidence = finalize({
      ...trace, evidenceId: id, localLocator: 'fixture-locator', disclosure: 'redacted_excerpt',
      redaction: { ...redaction, humanReviewed: reviewed },
      excerpts: [{ mediaType: 'text/plain', content: '核对状态', sourceDigest: sha256('origin'), transformationIds: [] }],
    })
    const item = revision(id, evidence)
    put(s.store, [evidence, item])
    review(s.store, item)
    s.access.roots.add(item.digest)
    s.access.readable.add(item.digest)
    s.access.readable.add(evidence.digest)
    const f = evidenceFixture(s, item)
    f.grant.excerptDigests.add(evidence.digest)
    return f
  }
  const f = add('reviewed', true)
  const preview = f.prepare()
  const output = preview.read()
  assert.deepEqual(output.sections.evidence[0].excerpts, [{ mediaType: 'text/plain', content: '核对状态' }])
  assert.deepEqual(output.provenance, { source: 'local', untrusted: true, purpose: 'verify', contentDigest: preview.contentDigest })
  assert.doesNotMatch(JSON.stringify(output), /localLocator|fixture-locator|sessionDigest|sourceDigest/)
  output.sections.card.claim.statement = 'modified'
  assert.notEqual(preview.read().sections.card.claim.statement, 'modified')
  f.grant.excerptDigests.clear()
  assert.equal(preview.read(), null)
  assert.equal(f.prepare().read().sections.evidence[0].excerpts, undefined)
  assert.equal(add('unreviewed', false).prepare().read().sections.evidence[0].excerpts, undefined)
})

test('L2 refuses an omitted, inherited or over-budget counterexample instead of trimming it', t => {
  const s = setup(t, 'l2-cases', r => {
    const example = { caseId: '1', contextSummary: 'online', actionSummary: 'check', outcomeSummary: 'ok',
      traceEvidenceRefs: r.evidenceRefs, redaction }
    r.cases = [{ positive: example, negative: { ...example, caseId: '2', outcomeSummary: '离线时失败' }, difference: 'offline' }]
    r.recipe = {
      strategy: 'check', preconditions: [], checkpoints: [], fallbacks: [], stopConditions: ['stop'],
      steps: [{ stepId: 'read', instruction: 'verify', riskClass: 'read_only' }],
    }
  })
  const f = evidenceFixture(s, s.root)
  const preview = f.prepare()
  const body = preview.read().sections
  assert.equal(body.cases[0].negative.outcomeSummary, '离线时失败')
  assert.equal(body.recipe.steps[0].instruction, 'verify')
  assert.deepEqual(body.card.stopConditions, ['stop'])
  const sub = subscription(s, s.root)
  sub.grant.roots = new Set([s.root.digest])
  const offered = sub.run().offer
  assert.equal(offered.plan.selections[0].requiredNegativeCase, true)
  assert.deepEqual(offered.preview.read().sections.cases, body.cases)
  sub.grant.allowedSections.delete('cases')
  assert.equal(offered.preview.read(), null)
  assert.deepEqual(body.evidence.map(e => e.digest), [s.a.trace.digest])
  assert.equal(preview.bytes, Buffer.byteLength(JSON.stringify(body), 'utf8'))
  assert.equal(preview.estimatedTokens, Math.ceil(preview.bytes / 4))
  f.grant.maxBytes = preview.bytes
  f.grant.estimatedMaxTokens = preview.estimatedTokens
  assert.ok(preview.read())
  assert.equal(withPlan(s, f, p => { p.totalBudget.maxBytes = preview.bytes - 1 }), null)
  assert.equal(withPlan(s, f, (_, sel) => { sel.maxEstimatedTokens = preview.estimatedTokens - 1 }), null)
  assert.equal(withPlan(s, f, (_, sel) => {
    sel.requiredNegativeCase = false
    sel.sections = sel.sections.filter(k => k !== 'cases')
  }), null)
  assert.equal(evidenceFixture(s).prepare(), null)
  assert.equal(evidenceFixture(s, s.root, { capsule: { abstractIntent: 'stop' } }).prepare(), null)
})

test('L2 preserves evidence unique to the selected claim and blocks conflicts carried by a parent', t => {
  const s = setup(t, 'l2-claim')
  const distinct = revision('distinct', s.a.trace, [], r => {
    r.claims[0].supportingEvidenceRefs = [ref(s.b.trace)]
  })
  const contested = revision('contested', s.a.trace, [], r => {
    r.claims[0].contradictingEvidenceRefs = [ref(s.b.trace)]
  })
  const child = revision('downstream', s.b.trace, [contested])
  put(s.store, [distinct, contested, child])
  for (const r of [distinct, contested, child]) {
    review(s.store, r)
    s.access.roots.add(r.digest)
    s.access.readable.add(r.digest)
  }
  const { sections } = evidenceFixture(s, distinct).prepare().read()
  assert.deepEqual(sections.card.claim.supporting, [s.b.trace.digest])
  assert.deepEqual(sections.evidence.map(e => e.digest), [s.a.trace.digest, s.b.trace.digest])
  assert.equal(evidenceFixture(s, child).prepare(), null)
  assert.equal(evidenceFixture(s, contested).prepare(), null)
})

function subscription(s, revision = s.joined) {
  const { scopeDigest, receiverDigest, policyDigest } = s.access
  const design = {
    scopeDigest, receiverDigest, policyDigest, stratumDigest: sha256('family-x'), evaluatorDigest: sha256('grade'),
    values: { correction: 1, regression: 1.5 }, pushProbability: 0.5,
  }
  const { input: { capsule }, grant } = evidenceFixture(s, revision)
  const input = {
    design, opportunityId: 'abc01234-0000-4000-8000-000000000001', arm: 'push', capsule,
    trigger: 'failed_check', categories: ['experience'], localSufficient: false, remainingOffers: 1,
    maxBytes: 8192, estimatedMaxTokens: 2048, recentSourceKeys: [],
  }
  const controller = new AbortController()
  const host = {
    signal: controller.signal, directory: () => grant,
    authorizeEvidence: r => ({ ...grant, planDigest: r.plan.digest, claimId: r.claim.claimId }),
  }
  const run = (changes = {}, hooks = {}) => decideTaskSubscription(s.store, { ...input, ...changes }, { ...host, ...hooks })
  return { input, grant, controller, host, run }
}

test('a subscription selects at most one verification plan and suppresses shared origins and recent deliveries', t => {
  const s = setup(t, 'subscription')
  const { run, input } = subscription(s)
  const { assignment, decisionDigest, offer } = run()
  const { subscription: sub, candidates, selected } = assignment
  assert.equal(sub.status, 'recommended')
  assert.equal(decisionDigest, recommendationDecisionDigest(input.design, assignment))
  assert.deepEqual(candidates.map(c => c.revisionDigest).sort(), [s.root.digest, s.other.digest].sort())
  assert.deepEqual(selected, candidates[0])
  assert.equal(new Set(sub.sourceGroups.flat()).size, sub.sourceGroups.flat().length)
  assert.doesNotMatch(JSON.stringify(assignment), /check status|statement-|session-a/)
  assert.equal(offer.plan.selections.length, 1)
  assert.equal(offer.plan.selections[0].experienceRef.digest, selected.revisionDigest)
  assert.equal(offer.preview.sections, undefined)
  assert.equal(offer.preview.read().provenance.purpose, 'verify')
  assert.deepEqual(run({ recentSourceKeys: sub.sourceGroups[0] }).assignment.selected, candidates[1])
  const quiet = run({ recentSourceKeys: sub.sourceGroups.flat() }, { authorizeEvidence: () => assert.fail() })
  assert.equal(quiet.assignment.subscription.status, 'cooldown')
  assert.equal(quiet.offer, null)
  const bad = structuredClone(assignment)
  bad.subscription.sourceGroups[1].push(sub.sourceGroups[0][0])
  assert.throws(() => recommendationDecisionDigest(input.design, bad), /Inconsistent subscription/)
  assert.throws(() => recommendationDecisionDigest(input.design, {
    ...assignment, subscription: { ...sub, status: 'conflict' },
  }), /Inconsistent subscription/)
})

test('control, early refusals and invalid allocations do not inspect the directory', t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2029-01-01T00:00:00Z') })
  const { run, controller, input } = subscription(setup(t, 'early'))
  const hooks = { directory: () => assert.fail('unexpected read'), authorizeEvidence: () => assert.fail() }
  for (const [changes, status] of [
    [{ arm: 'pull' }, 'control'], [{ localSufficient: true }, 'local_sufficient'],
    [{ remainingOffers: 0 }, 'quota'], [{ maxBytes: 0 }, 'budget'], [{ estimatedMaxTokens: 0 }, 'budget'],
  ]) {
    const { assignment, offer } = run(changes, hooks)
    assert.equal(assignment.subscription.status, status)
    assert.equal(assignment.reason, status === 'control' ? 'control' : 'withheld')
    assert.deepEqual(assignment.candidates, [])
    assert.equal(offer, null)
  }
  assert.throws(() => run({ design: { ...input.design, pushProbability: 1 } }, hooks), /pushProbability/)
  assert.throws(() => run({ arm: 'other' }, hooks), /arm/)
  t.mock.timers.tick(Date.parse(input.capsule.expiresAt) - Date.now())
  assert.equal(run({}, hooks).assignment.subscription.status, 'expired')
  controller.abort()
  assert.equal(run({}, hooks).assignment.subscription.status, 'cancelled')
})

test('no match, conflict, missing permissions and over-budget are distinct and never probe another candidate', t => {
  const s = setup(t, 'refusals')
  const { run, grant, host } = subscription(s)
  const deny = { authorizeEvidence: () => assert.fail('unexpected authorization request') }
  assert.equal(run({ categories: ['knowledge'] }, deny).assignment.reason, 'no_match')
  for (const changes of [{ scopeDigest: sha256('other') }, { receiverDigest: sha256('other') },
    { policyDigest: sha256('other') }, { maxDepth: 'L1' }]) {
    const result = run({}, { ...deny, directory: () => ({ ...grant, ...changes }) })
    assert.equal(result.assignment.subscription.status, 'unavailable')
    assert.equal(result.offer, null)
  }
  for (const [maxBytes, status] of [[1, 'budget'], [8192, 'unavailable']]) {
    let calls = 0
    const { assignment, offer } = run({ maxBytes }, { authorizeEvidence(r) {
      calls++
      return status === 'budget' ? host.authorizeEvidence(r) : null
    } })
    assert.equal(assignment.candidates.length, 2)
    assert.equal(assignment.subscription.status, status)
    assert.equal(assignment.selected, null)
    assert.equal(offer, null)
    assert.equal(calls, 1)
  }
  const disputed = revision('disputed', s.b.trace, [], r => { r.claims[0].contradictingEvidenceRefs = [ref(s.a.trace)] })
  const derived = revision('disputed-child', s.b.trace, [disputed])
  put(s.store, [disputed, derived])
  for (const r of [disputed, derived]) {
    review(s.store, r)
    grant.readable.add(r.digest)
  }
  grant.roots = new Set([derived.digest])
  assert.equal(run({}, deny).assignment.subscription.status, 'conflict')
})

test('previews recheck the directory, plan permission, cancellation and revocation through a diamond', t => {
  const s = setup(t, 'live')
  const { run, controller, host, grant } = subscription(s)
  grant.roots = new Set([s.joined.digest])
  let current = grant
  let permit = true
  const { offer } = run({}, {
    directory: () => current, authorizeEvidence: r => permit ? host.authorizeEvidence(r) : null,
  })
  assert.ok(offer.preview.read())
  current = { ...grant, readable: new Set(grant.readable) }
  current.readable.delete(s.root.digest)
  assert.equal(offer.preview.read(), null)
  current = grant
  permit = false
  assert.equal(offer.preview.read(), null)
  permit = true
  const second = run({}, { signal: undefined })
  controller.abort()
  assert.equal(offer.preview.read(), null)
  assert.ok(second.offer.preview.read())
  revoke(s.store, s.root)
  assert.equal(second.offer.preview.read(), null)
  assert.equal(run({}, { signal: undefined }).assignment.reason, 'no_match')
})

test('only a separate receipt counts as delivery and the ledger retains assigned silent tasks', t => {
  const s = setup(t, 'ledger')
  const { run, input: { design, capsule } } = subscription(s)
  const selected = run()
  const control = run({ arm: 'pull', opportunityId: 'abc01234-0000-4000-8000-000000000002' })
  const silent = run({ localSufficient: true, opportunityId: 'abc01234-0000-4000-8000-000000000003' })
  const assignments = [selected.assignment, control.assignment, silent.assignment]
  const asOf = new Date().toISOString()
  const windowId = '42e58a88-fb85-4c26-af2d-0360e887ce99'
  const access = { ...s.access, readable: new Set([...s.access.readable, capsule.digest]) }
  const checkpoint = { windowId, design, assignments, asOf, append: [] }
  const before = auditStoredRecommendation(s.store, checkpoint, access).result
  assert.equal(before.counts.delivered, 0)
  assert.equal(before.evaluation.arms.push.total, 2)
  assert.equal(before.evaluation.arms.pull.total, 1)
  assert.equal(before.evaluation.decisions.withheld, 1)
  assert.equal(before.evaluation.incrementalCost, null)
  const receivedAt = new Date(Date.parse(asOf) + 1000).toISOString()
  const event = { decisionDigest: selected.decisionDigest, receivedAt, kind: 'delivered', plan: selected.offer.plan }
  const after = auditRecommendationLifecycle({ design, assignments, receipts: [], asOf: receivedAt }, [event])
  assert.equal(after.counts.delivered, 1)
  assert.equal(after.counts.injected, 0)
  assert.equal(after.counts.adopted, 0)
  assert.equal(after.evaluation.arms.push.missing, 2)
  put(s.store, [selected.offer.plan])
  access.readable.add(selected.offer.plan.digest)
  const { plan, ...delivery } = event
  const append = [{ ...delivery, objectDigest: plan.digest }]
  const replay = auditStoredRecommendation(s.store, { ...checkpoint, asOf: receivedAt, append }, access).result
  assert.deepEqual(replay.counts, after.counts)
  assert.deepEqual(replay.evaluation, after.evaluation)
  assert.throws(() => auditStoredRecommendation(s.store, { ...checkpoint, assignments: assignments.slice(0, 2) }, access))
})

// Deliberately extreme synthetic labels to exercise the priority branch. These
// reused fixtures are not independent observations or a study of effectiveness.
function retestFixture(t, name) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2029-01-01T00:00:00Z') })
  const s = setup(t, name)
  const { input, grant, run } = subscription(s)
  grant.roots = new Set([s.joined.digest])
  const { design, trigger, capsule } = input
  const readable = new Set([...grant.readable, capsule.digest])
  const id = n => 'abc01234-0000-4000-8000-' + String(n).padStart(12, '0')
  const now = () => new Date().toISOString()
  const asOf = now(), windows = [], offers = []
  const access = {
    scopeDigest: design.scopeDigest, receiverDigest: design.receiverDigest, readable, safety: 'clear',
    environmentDigest: sha256('host'), retrievalDigest: sha256('strong'),
  }
  const pools = Array.from({ length: 24 }, (_, i) => {
    const task = createTaskCapsule({
      taxonomy: ['x'], abstractIntent: 'case ' + i, constraints: [], acceptanceTraits: [],
      riskClass: 'read_only', omittedSensitiveFields: ['rawPrompt'],
    })
    const windowId = id(3 * i), pullId = id(3 * i + 1), pushId = id(3 * i + 2)
    const pull = run({ arm: 'pull', opportunityId: pullId, capsule: task })
    const push = run({ opportunityId: pushId, capsule: task })
    const { plan } = push.offer
    offers.push(plan)
    put(s.store, [task, plan])
    readable.add(task.digest)
    readable.add(plan.digest)
    const window = { windowId, assignments: [pull.assignment, push.assignment] }
    windows.push(window)
    const append = [pull, push].flatMap(({ decisionDigest, offer }) => {
      const base = { decisionDigest, receivedAt: asOf }
      return [
        ...(offer ? [{ ...base, kind: 'delivered', objectDigest: plan.digest }] : []),
        { ...base, kind: 'lookup_close', requests: 0 },
        { ...base, kind: 'grade', passed: !!offer, cost: 0 },
      ]
    })
    auditStoredRecommendation(s.store, { ...window, design, asOf, append }, access)
    return { poolDigest: sha256('pool-' + i), sharedInputs: [],
      tasks: [{ taskDigest: sha256('task-' + i), capsuleDigest: task.digest, windowId, pullId, pushId }] }
  })
  const plan = {
    design, pools, environmentDigest: access.environmentDigest, retrievalDigest: access.retrievalDigest,
    ...windows[0].assignments[1].selected, startsAt: asOf, expiresAt: new Date(Date.now() + 120000).toISOString(),
    minimumNet: 0.01, armCostCap: 0.25, familySize: 1, familyAlpha: 0.05,
  }
  const registeredDigest = pairedRouteDigest(plan)
  const request = { plan, registeredDigest, windows, asOf, generation: 7, capsuleDigest: capsule.digest }
  const history = (at = asOf) => assessPairedRoute(s.store, { ...request, asOf: at }, access)
  const report = history()
  assert.equal(report.advice, 'prioritize_retest')
  const host = { ...access, registeredDigest, design, trigger, directory: grant, generation: 7, capsule,
    evidenceDigest: report.evidenceDigest, maxAssignmentAgeMs: 30000, localSufficient: false }
  const review = (changes = {}, row = {}) => reviewPairedRetest(s.store, { ...request, ...row }, { ...host, ...changes })
  assert.equal(review(), 'prioritize_retest')
  const seal = (i, append = []) =>
    auditStoredRecommendation(s.store, { ...windows[i], design, asOf: now(), append }, access)
  return { s, history, report, review, host, request, seal, offers, now }
}

test('current retest priority requires the same task generation, design, trigger, report and live ancestry', t => {
  const { s, review, host, request } = retestFixture(t, 'retest')
  const other = sha256('other')
  let retained
  const first = request.windows[0]
  const stream = sha256(canonicalJson([host.scopeDigest, host.receiverDigest, first.windowId]))
  const roster = sha256(canonicalJson([host.design, first.assignments]))
  s.store.inspectCurrentRecommendations(reader =>
    reader.recommendationCheckpoint({ stream, roster, asOf: request.asOf }, (_, deleted) => { retained = deleted }))
  assert.throws(() => retained(s.joined.digest), /Closed/)
  assert.equal(review({ safety: 'suspended', localSufficient: true }), 'pause')
  assert.equal(review({ safety: 'unknown' }), 'hold')
  assert.equal(review({ localSufficient: true }), 'hold')
  for (const change of [
    { generation: 9 }, { registeredDigest: other }, { evidenceDigest: other }, { trigger: 'task_start' },
    { receiverDigest: other }, { environmentDigest: other }, { retrievalDigest: other },
    { design: { ...host.design, stratumDigest: other } }, { design: { ...host.design, evaluatorDigest: other } },
    { directory: null }, { directory: { ...host.directory, maxDepth: 'L1' } },
    { directory: { ...host.directory, policyDigest: other } }, { readable: new Set() },
    { directory: { ...host.directory, readable: new Set([...host.directory.readable].filter(d => d !== s.a.trace.digest)) } },
  ]) assert.equal(review(change), 'revalidate')
  assert.equal(review({}, { capsuleDigest: other }), 'revalidate')
  const foreign = evidenceFixture(s, s.joined, { capsule: { taxonomy: ['y'] } }).input.capsule
  host.readable.add(foreign.digest)
  assert.equal(review({ capsule: foreign }, { capsuleDigest: foreign.digest }), 'revalidate')
  assert.equal(review({}, { windows: request.windows.slice(1) }), 'revalidate')
  revoke(s.store, s.root)
  assert.equal(review(), 'revalidate')
})

test('a new seal cannot rejuvenate aged assignments, an expired capsule or an expired registration', t => {
  const { s, review, host, request, seal, history, now } = retestFixture(t, 'retest-age')
  const short = evidenceFixture(s, s.joined, { capsule: { ttlSeconds: 1 } }).input.capsule
  host.readable.add(short.digest)
  t.mock.timers.setTime(Date.parse(request.asOf) - 1)
  assert.equal(review(), 'revalidate')
  t.mock.timers.tick(1)
  assert.equal(review({ capsule: short }, { capsuleDigest: short.digest }), 'prioritize_retest')
  t.mock.timers.tick(1000)
  assert.equal(review({ capsule: short }, { capsuleDigest: short.digest }), 'revalidate')
  t.mock.timers.tick(28999)
  assert.equal(review(), 'prioritize_retest')
  t.mock.timers.tick(1)
  request.windows.forEach((_, i) => seal(i))
  const pin = { evidenceDigest: history(now()).evidenceDigest }
  const updated = { asOf: now() }
  assert.equal(review(pin, updated), 'revalidate')
  const longer = { ...pin, maxAssignmentAgeMs: 200000 }
  assert.equal(review(longer, updated), 'prioritize_retest')
  const temp = evidenceFixture(s, s.joined, { capsule: { abstractIntent: 'temporary' } }).input.capsule
  host.readable.add(temp.digest)
  put(s.store, [temp])
  const checkTemp = () => review({ ...longer, capsule: temp }, { ...updated, capsuleDigest: temp.digest })
  assert.equal(checkTemp(), 'prioritize_retest')
  s.store.deleteObjectBody({ digest: temp.digest, reason: 'synthetic fixture' })
  assert.equal(checkTemp(), 'revalidate')
  t.mock.timers.tick(90000)
  assert.equal(review(longer, updated), 'revalidate')
})

test('one late harm receipt blocks a stale positive report without rewriting historical grades', t => {
  const { s, review, host, request, seal, history, report, now, offers } = retestFixture(t, 'retest-harm')
  const last = request.windows.length - 1
  const row = request.windows[last].assignments[1]
  t.mock.timers.tick(10)
  const feedback = withMeasurement(createFeedbackEvent({
    experienceRef: offers[last].selections[0].experienceRef, decision: 'rejected', outcome: 'harmful', now: now(),
  }), { runId: row.opportunityId })
  put(s.store, [feedback])
  host.readable.add(feedback.digest)
  seal(last, [{ decisionDigest: recommendationDecisionDigest(host.design, row), kind: 'feedback',
    receivedAt: now(), objectDigest: feedback.digest }])
  assert.equal(review(), 'revalidate')
  assert.deepEqual(history(), report)
  for (let i = 0; i < last; i++) seal(i)
  const current = history(now())
  assert.equal(current.counts.adverse, 1)
  assert.deepEqual(current.observedNet, report.observedNet)
  assert.equal(review({ evidenceDigest: current.evidenceDigest }, { asOf: now() }), 'pause')
})

test('current review cannot append, escape its snapshot or ignore a concurrent withdrawal', t => {
  const s = setup(t, 'retest-race')
  const other = new LocalEvidenceStore(s.path)
  t.after(() => other.close())
  const reader = s.store.inspectCurrentRecommendations(r => r)
  assert.throws(() => reader.getByDigest(s.root.digest), /Closed/)
  assert.throws(() => s.store.inspectCurrentRecommendations(r => r.recommendationCheckpoint({
    stream: sha256('s'), roster: sha256('r'), asOf: new Date().toISOString(), append: [],
  }, () => 1)), /unavailable/)
  assert.throws(() => s.store.inspectCurrentRecommendations(r => {
    assert.ok(r.getByDigest(s.root.digest))
    revoke(other, s.root)
    assert.ok(r.directorySnapshot(s.access.roots, s.access.readable).objects.has(s.root.digest))
  }), /snapshot changed/)
  assert.deepEqual(listed(s.read()), [s.other.digest])
})

function metered(t, name, limits = {}, updateRoot) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2029-01-01T00:00:00Z') })
  const s = setup(t, name, updateRoot)
  const { input, host, grant, controller } = subscription(s)
  const { remainingOffers, recentSourceKeys, ...request } = input
  const { design, capsule } = request
  const { scopeDigest, receiverDigest, policyDigest } = design
  const quota = { scopeDigest, receiverDigest, policyDigest, maxOffers: 1, windowMs: 1000, cooldownMs: 2000, ...limits }
  const id = n => 'abc01234-0000-4000-8000-' + String(n).padStart(12, '0')
  const attempt = (n, changes = {}, hooks = {}, db = s.store, cap = quota) =>
    reserveTaskSubscription(db, { ...request, opportunityId: id(n), ...changes }, { ...host, ...hooks }, cap)
  const access = { ...s.access, readable: new Set([...s.access.readable, capsule.digest]) }
  function record(result, plan) {
    const common = { decisionDigest: result.decisionDigest, receivedAt: new Date().toISOString() }
    if (!plan) return { ...common, kind: 'undelivered' }
    put(s.store, [plan])
    access.readable.add(plan.digest)
    return { ...common, kind: 'delivered', objectDigest: plan.digest }
  }
  const log = (results, append, n = 50) => auditStoredRecommendation(s.store, {
    design, windowId: id(n), assignments: results.map(r => r.assignment), asOf: new Date().toISOString(), append,
  }, access)
  return { s, host, grant, controller, design, capsule, quota, attempt, record, log }
}

test('a single take survives reconnect, exact receipts do not refresh quota or cooldown, and changing limits fails', t => {
  const { s, grant, design, quota, attempt, record, log } = metered(t, 'quota-window')
  grant.roots = new Set([s.root.digest])
  const a = attempt(1)
  assert.ok(a.offer)
  assert.throws(() => attempt(1), /already reserved/)
  const other = new LocalEvidenceStore(s.path)
  t.after(() => other.close())
  const noRead = { directory: () => assert.fail('unexpected directory read') }
  assert.equal(attempt(2, {}, noRead, other).assignment.subscription.status, 'quota')
  assert.equal(attempt(3, { arm: 'pull' }, noRead).assignment.reason, 'control')
  assert.throws(() => attempt(4, {}, noRead, other, { ...quota, maxOffers: 2 }), /quota unavailable/)
  assert.throws(() => attempt(5, {}, noRead, other, { ...quota, receiverDigest: sha256('wrong') }), /quota unavailable/)
  const updated = { ...design, policyDigest: sha256('new-policy'), stratumDigest: sha256('other-task') }
  assert.equal(attempt(6, { design: updated }, noRead, other, {
    ...quota, policyDigest: updated.policyDigest,
  }).assignment.subscription.status, 'quota')
  const { content, plan } = a.offer.readOnce()
  assert.equal(content.provenance.purpose, 'verify')
  assert.equal(plan.digest, a.offer.planDigest)
  assert.equal(a.offer.readOnce(), null)
  assert.equal(log([a], []).result.counts.deliveryUnknown, 1)
  t.mock.timers.tick(100)
  const receipt = record(a, plan)
  assert.equal(log([a], [receipt]).result.counts.delivered, 1)
  t.mock.timers.tick(999)
  assert.equal(log([a], [receipt]).result.counts.delivered, 1)
  assert.equal(attempt(7, {}, noRead).assignment.subscription.status, 'quota')
  t.mock.timers.tick(1)
  assert.equal(attempt(8).assignment.subscription.status, 'cooldown')
  assert.throws(() => log([a], [record(a)], 51), /quota unavailable/)
  t.mock.timers.tick(1000)
  assert.ok(attempt(9, {}, {}, other).offer)
})

test('cancellation and explicit non-delivery free reservations, lost receipts remain pending past expiry', t => {
  const { s, attempt, record, log, controller, grant, capsule } = metered(t, 'quota-abort')
  const a = attempt(1)
  controller.abort()
  assert.equal(a.offer.readOnce(), null)
  const hooks = { signal: undefined }
  assert.equal(attempt(2, {}, hooks).assignment.subscription.status, 'quota')
  assert.equal(log([a], [record(a)]).result.counts.undelivered, 1)
  const b = attempt(3, {}, hooks)
  assert.ok(b.offer)
  t.mock.timers.tick(Date.parse(capsule.expiresAt) - Date.now())
  assert.equal(b.offer.readOnce(), null)
  const fresh = () => {
    grant.expiresAtMs = Date.now() + 60000
    return { capsule: evidenceFixture(s).input.capsule }
  }
  const c = attempt(4, fresh(), hooks)
  assert.ok(c.offer.readOnce())
  t.mock.timers.tick(301000)
  const other = new LocalEvidenceStore(s.path)
  t.after(() => other.close())
  assert.equal(attempt(5, fresh(), hooks, other).assignment.subscription.status, 'quota')
})

test('a delayed delivery uses the settlement clock and a missing quota table cannot reset capacity', t => {
  const { s, attempt, record, log, grant } = metered(t, 'quota-delay')
  const a = attempt(1)
  const { plan } = a.offer.readOnce()
  const receipt = record(a, plan)
  t.mock.timers.tick(5000)
  assert.equal(log([a], [receipt]).result.counts.delivered, 1)
  assert.equal(attempt(2).assignment.subscription.status, 'quota')
  t.mock.timers.setTime(Date.now() - 1)
  assert.throws(() => attempt(3), /quota unavailable/)
  t.mock.timers.tick(1001)
  grant.roots = new Set([a.assignment.selected.revisionDigest])
  assert.equal(attempt(4).assignment.subscription.status, 'cooldown')
  const db = new DatabaseSync(s.path)
  try {
    const row = db.prepare('SELECT * FROM local_subscription_holds_v1').get()
    assert.doesNotMatch(JSON.stringify(row), /check status|statement-|session-a|abc01234/)
    db.exec('DROP TABLE local_subscription_holds_v1')
  } finally { db.close() }
  assert.throws(() => attempt(5), /quota unavailable/)
})

test('quota reservation races turn into silent assignments and do not run host callbacks under the SQLite lock', t => {
  for (const [maxOffers, status] of [[1, 'quota'], [2, 'cooldown']]) {
    const s = setup(t, 'race-' + status)
    const { input, host, grant } = subscription(s)
    const { remainingOffers, recentSourceKeys, ...request } = input
    const { scopeDigest, receiverDigest, policyDigest } = grant
    const quota = { scopeDigest, receiverDigest, policyDigest, maxOffers, windowMs: 60000, cooldownMs: 0 }
    const other = new LocalEvidenceStore(s.path)
    t.after(() => other.close())
    const winner = { ...request, opportunityId: 'abc01234-0000-4000-8000-000000000002' }
    const raced = reserveTaskSubscription(s.store, request, { ...host, authorizeEvidence(r) {
      assert.ok(reserveTaskSubscription(other, winner, host, quota).offer)
      return host.authorizeEvidence(r)
    } }, quota)
    assert.equal(raced.assignment.subscription.status, status + '_race')
    assert.equal(raced.assignment.selected, null)
    assert.equal(raced.offer, null)
    assert.equal(recommendationDecisionDigest(request.design, raced.assignment), raced.decisionDigest)
    const different = { ...request.design, receiverDigest: sha256('second') }
    const access = { ...grant, receiverDigest: different.receiverDigest }
    const isolated = reserveTaskSubscription(other, { ...request, design: different }, {
      directory: () => access, authorizeEvidence: r => ({ ...host.authorizeEvidence(r), receiverDigest: different.receiverDigest }),
    }, { ...quota, receiverDigest: different.receiverDigest })
    assert.ok(isolated.offer)
    revoke(s.store, s.root)
    revoke(s.store, s.other)
    assert.equal(isolated.offer.readOnce(), null)
  }
})

test('invalid delivery rolls back the entire journal batch including an earlier release', t => {
  const { host, attempt, record, log } = metered(t, 'quota-atomic', { maxOffers: 2 })
  const a = attempt(1)
  let plan
  const b = attempt(2, {}, { authorizeEvidence(r) {
    plan = r.plan
    return host.authorizeEvidence(r)
  } })
  assert.notEqual(a.assignment.selected.revisionDigest, b.assignment.selected.revisionDigest)
  assert.throws(() => log([a, b], [record(a), record(b, plan)]), /quota unavailable/)
  assert.throws(() => log([a, b], undefined), /checkpoint unavailable/)
  assert.equal(attempt(3).assignment.subscription.status, 'quota')
  assert.ok(b.offer.readOnce())
  const corrected = log([a, b], [record(a), record(b, plan)])
  assert.equal(corrected.result.counts.delivered, 1)
  assert.equal(corrected.result.counts.undelivered, 1)
  assert.equal(a.offer.readOnce(), null)
  assert.deepEqual(attempt(4).assignment.selected, a.assignment.selected)
})

test('two OS processes see the same available slot but only one can reserve it, even across restart', { timeout: 45000 }, async t => {
  const s = setup(t, 'quota-process')
  const { scopeDigest, receiverDigest } = s.access
  const group = { scopeDigest, receiverDigest, maxOffers: 1, windowMs: 60000, cooldownMs: 60000 }
  const key = i => ({ ...group, opportunityId: 'abc01234-0000-4000-8000-00000000000' + i })
  const script = `
    const { LocalEvidenceStore, sha256 } = require(process.argv[1])
    const db = new LocalEvidenceStore(process.argv[2])
    const key = JSON.parse(process.argv[3])
    const id = key.opportunityId
    process.once('message', () => {
      const result = db.reserveSubscription(key, {
        decisionDigest: sha256('decision-' + id), planDigest: sha256('plan-' + id),
        sourceKeys: [sha256('source-' + id)], expiresAtMs: Date.now() + 60000,
      })
      db.close()
      process.send(result)
    })
    process.send(db.subscriptionCapacity(key).remainingOffers)
  `
  const children = []
  const observed = []
  const results = await Promise.all([1, 2].map(i => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['-e', script, bundle, s.path, JSON.stringify(key(i))], {
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true,
    })
    children.push(child)
    t.after(() => { if (child.exitCode === null) child.kill() })
    let stderr = '', status
    child.stderr.on('data', chunk => { stderr += chunk })
    child.once('error', reject)
    child.on('message', value => {
      if (typeof value === 'string') status = value
      else {
        observed.push(value)
        if (observed.length === 2) for (const peer of children) peer.send('reserve')
      }
    })
    child.on('close', code => code === 0 ? resolve(status) : reject(new Error(stderr)))
  })))
  assert.deepEqual(observed, [1, 1])
  assert.deepEqual(results.sort(), ['quota', 'reserved'])
  const restart = new LocalEvidenceStore(s.path)
  t.after(() => restart.close())
  assert.equal(restart.subscriptionCapacity(key(3)).remainingOffers, 0)
})

function stopReview(fixture, decisions) {
  const { s, design, grant } = fixture
  const access = {
    scopeDigest: design.scopeDigest, receiverDigest: design.receiverDigest, directory: grant,
    reviewable: new Set(decisions.filter(r => r.assignment.selected).map(r => r.decisionDigest)),
  }
  const request = { design, assignments: decisions.map(r => r.assignment) }
  const run = (acknowledge = [], permissions = {}, db = s.store) =>
    reviewTaskSubscriptions(db, { ...request, acknowledge }, { ...access, ...permissions })
  return { request, access, run }
}
const clearReview = { suspended: [], pending: [] }

test('a withdrawn common ancestor stops its taken descendant even at full quota, without inventing delivery', t => {
  const f = metered(t, 'stop-late')
  const { s, attempt, record, log, grant } = f
  grant.roots = new Set([s.joined.digest])
  const a = attempt(1)
  const { plan } = a.offer.readOnce()
  const quiet = attempt(2)
  const control = attempt(3, { arm: 'pull' })
  assert.equal(quiet.assignment.subscription.status, 'quota')
  const roster = [a, quiet, control]
  const { run } = stopReview(f, roster)
  assert.deepEqual(run(), clearReview)
  const before = log(roster, [])
  const peer = new LocalEvidenceStore(s.path)
  t.after(() => peer.close())
  revoke(peer, s.root)
  const stopped = run()
  assert.deepEqual(stopped.suspended, [a.decisionDigest])
  assert.equal(stopped.pending.length, 1)
  const [notice] = stopped.pending
  assert.deepEqual(Object.keys(notice).sort(), ['decisionDigest', 'noticeDigest'])
  assert.equal(notice.decisionDigest, a.decisionDigest)
  for (const hidden of [s.root.digest, s.joined.digest, plan.digest, 'statement-', 'check status'])
    assert.ok(!JSON.stringify(stopped).includes(hidden))
  assert.deepEqual(run([], {}, peer), stopped)
  assert.deepEqual(log(roster, undefined), before)
  assert.equal(before.result.counts.deliveryUnknown, 1)
  assert.equal(before.result.counts.delivered, 0)
  assert.deepEqual(run([notice.noticeDigest]), { suspended: [a.decisionDigest], pending: [] })
  assert.equal(attempt(4).assignment.subscription.status, 'quota')
  t.mock.timers.tick(1)
  const delivered = log(roster, [record(a, plan)])
  assert.equal(delivered.result.counts.delivered, 1)
  assert.equal(delivered.result.counts.injected, 0)
  assert.equal(delivered.result.evaluation.arms.push.missing, 2)
  const late = run([notice.noticeDigest], {}, peer)
  assert.equal(late.pending.length, 1)
  assert.notEqual(late.pending[0].noticeDigest, notice.noticeDigest)
  assert.throws(() => run([notice.noticeDigest]), /review unavailable/)
  assert.deepEqual(run(), late)
  const ack = [late.pending[0].noticeDigest]
  assert.deepEqual(run(ack), { suspended: [a.decisionDigest], pending: [] })
  assert.deepEqual(run(ack, {}, peer), run())
  assert.deepEqual(log(roster, undefined), delivered)
})

test('a dispute stops only the affected receipt, and permission to review grants no body access', t => {
  const f = metered(t, 'stop-dispute', { maxOffers: 2 })
  const { s, attempt, record, log, grant } = f
  const a = attempt(1), b = attempt(2)
  const roster = [a, b]
  log(roster, roster.map(d => record(d, d.offer.readOnce().plan)))
  const { run, request, access } = stopReview(f, roster)
  const affected = roster.find(d => d.assignment.selected.revisionDigest === s.root.digest)
  put(s.store, [finalize({
    protocolVersion, objectType: 'contention', contentionId: 'stop-conflict',
    claimRef: { experienceRef: ref(s.root), claimId: s.root.claims[0].claimId },
    supporting: [], contradicting: s.root.evidenceRefs, openedAt: new Date().toISOString(),
  })])
  for (const denied of [
    { scopeDigest: sha256('wrong') }, { receiverDigest: sha256('wrong') }, { directory: undefined },
    { directory: { ...grant, scopeDigest: sha256('other') } }, { reviewable: new Set([affected.decisionDigest]) },
  ]) assert.throws(() => run([], denied), /review unavailable/)
  const forged = structuredClone(request)
  forged.assignments[0].opportunityId = 'abc01234-0000-4000-8000-000000000080'
  const altered = recommendationDecisionDigest(f.design, forged.assignments[0])
  assert.throws(() => reviewTaskSubscriptions(s.store, forged, {
    ...access, reviewable: new Set([...access.reviewable, altered]),
  }), /review unavailable/)
  assert.deepEqual(run().suspended, [affected.decisionDigest])
  const other = roster.find(d => d !== affected)
  const restricted = stopReview(f, [other]).run([], { directory: null })
  assert.deepEqual(restricted.suspended, [other.decisionDigest])
  assert.equal(run().pending.length, 2)
  assert.ok(roster.every(d => d.offer.readOnce() === null))
})

test('stop acknowledgements are atomic, cannot be preissued, and never restore prior copies', t => {
  const f = metered(t, 'stop-ack', { maxOffers: 2 })
  const roster = [f.attempt(1), f.attempt(2)]
  for (const item of roster) assert.ok(item.offer.readOnce())
  const { run } = stopReview(f, roster)
  assert.throws(() => run([sha256('unknown')], { directory: null }), /review unavailable/)
  assert.deepEqual(run(), clearReview)
  const downgraded = { ...f.grant, maxDepth: 'L1' }
  const blocked = run([], { directory: downgraded })
  assert.deepEqual(blocked.suspended, roster.map(d => d.decisionDigest))
  const ids = blocked.pending.map(n => n.noticeDigest)
  assert.throws(() => run([ids[0], sha256('bad')]), /review unavailable/)
  assert.throws(() => run([ids[0], ids[0]]), /review unavailable/)
  assert.deepEqual(run(), blocked)
  const acknowledged = run(ids)
  assert.deepEqual(acknowledged, { suspended: blocked.suspended, pending: [] })
  const restart = new LocalEvidenceStore(f.s.path)
  t.after(() => restart.close())
  assert.deepEqual(run([], {}, restart), acknowledged)
})

test('only exposed copies enter review, including exact source expiry but excluding unused reservations', t => {
  const deadline = '2029-01-01T00:00:01Z'
  const f = metered(t, 'stop-expiry', { maxOffers: 2 }, r => { r.claims[0].scope.expiresAt = deadline })
  const { grant, attempt, s, log, record } = f
  grant.roots = new Set([s.root.digest])
  const a = attempt(1)
  assert.ok(a.offer.readOnce())
  grant.roots.add(s.other.digest)
  const b = attempt(2)
  assert.ok(b.offer)
  const { run } = stopReview(f, [a, b])
  t.mock.timers.tick(999)
  assert.deepEqual(run(), clearReview)
  t.mock.timers.tick(1)
  assert.deepEqual(run().suspended, [a.decisionDigest])
  const result = log([a, b], [record(b)])
  assert.equal(result.result.counts.undelivered, 1)
  assert.deepEqual(run([], { directory: null }).suspended, [a.decisionDigest])
  assert.equal(b.offer.readOnce(), null)
})

test('lost control history fails review, while deleted evidence suspends even an old receipt beyond cooldown', t => {
  const f = metered(t, 'stop-delete')
  const { s, grant, attempt, record, log } = f
  grant.roots = new Set([s.joined.digest])
  const a = attempt(1)
  log([a], [record(a, a.offer.readOnce().plan)])
  const { run } = stopReview(f, [a])
  t.mock.timers.tick(10000)
  const revocation = revoke(s.store, s.other)
  s.store.deleteObjectBody({ digest: revocation.digest, reason: 'incomplete control history' })
  assert.throws(() => run(), /Incomplete directory governance/)
  put(s.store, [revocation])
  assert.deepEqual(run(), clearReview)
  s.store.deleteObjectBody({ digest: s.a.trace.digest, reason: 'erase first source' })
  assert.deepEqual(run().suspended, [a.decisionDigest])
})

function challengeFixture(s, witness = s.other) {
  const options = { capsule: { now: new Date().toISOString() } }
  const material = evidenceFixture(s, s.root, options)
  const evidence = evidenceFixture(s, witness, options)
  const c = {
    nonce: sha256('once'), material: material.input, materialContent: material.prepare().contentDigest,
    witness: evidence.input, witnessContent: evidence.prepare().contentDigest,
    receiverGroup: sha256('primary'), reviewers: ['one', 'two', 'three'].map(x => sha256(x)),
    verifier: sha256('validator'), prior: sha256('prior'), contextual: sha256('contextual'),
  }
  const origins = new Map([s.a.trace.digest, s.b.trace.digest, c.receiverGroup, ...c.reviewers]
    .map(id => [id, new Set([sha256('source-' + id)])]))
  const grant = {
    challengeDigest: evidenceChallengeDigest(c), material: material.grant, witness: evidence.grant, origins,
  }
  const read = reviewer => ({
    scope: c.material.scopeDigest, item: c.material.capsule.digest, revision: c.material.claim.revisionDigest,
    reviewer, record: sha256('receipt-' + reviewer), exposure: 'before', answer: c.prior,
  })
  const proof = checkDigest => ({
    checkDigest, verifier: c.verifier, prior: 'supported', contextual: 'refuted',
    validFromMs: Date.now() - 1, expiresAtMs: Date.now() + 60000,
  })
  const prepare = () => prepareEvidenceChallenge(s.store, c, () => grant)
  return { c, grant, read, proof, prepare }
}

test('a challenge can only revert on specific positive and negative evidence together', t => {
  const s = setup(t, 'challenge-pair')
  const { c, grant, read, proof, prepare } = challengeFixture(s)
  const no = () => assert.fail('unnecessary read or proof request')
  const allowed = ['supported', 'refuted', 'unknown']
  for (const prior of allowed) for (const contextual of allowed) {
    const decide = prepare()
    const r = decide(read, (...args) => {
      assert.equal(args.length, 1)
      assert.match(args[0], /^sha256:[0-9a-f]{64}$/)
      return { ...proof(args[0]), prior, contextual }
    })
    const action = {
      supported: { supported: 'hold', refuted: 'revert', unknown: 'retain' },
      refuted: { supported: 'retain', refuted: 'hold', unknown: 'retain' },
      unknown: { supported: 'retain', refuted: 'hold', unknown: 'retain' },
    }[prior][contextual]
    assert.deepEqual(r, { action, reads: 3, checks: 1, challenged: true })
    assert.throws(() => decide(no, no), /Closed/)
  }
  assert.equal(prepare()(read, () => null).action, 'retain')
  const same = id => ({ ...read(id), answer: c.contextual })
  assert.deepEqual(prepare()(same, no), { action: 'retain', reads: 3, checks: 0, challenged: false })
  c.prior = c.contextual
  grant.challengeDigest = evidenceChallengeDigest(c)
  assert.deepEqual(prepare()(no, no), { action: 'retain', reads: 0, checks: 0, challenged: false })
})

test('a copied source, an indirect common ancestor or an unknown origin cannot authorize reversal', t => {
  const s = setup(t, 'challenge-lineage')
  const no = () => assert.fail('must not query verifier')
  // joined has a different direct trace but derives through two branches of root.
  for (const x of [s.root, s.joined, s.left]) {
    const f = challengeFixture(s, x)
    assert.deepEqual(f.prepare()(f.read, no), { action: 'retain', reads: 3, checks: 0, challenged: true })
  }
  const { c, grant, prepare, read } = challengeFixture(s)
  for (const id of [c.receiverGroup, ...c.reviewers, s.a.trace.digest]) {
    const saved = grant.origins.get(id)
    grant.origins.delete(id)
    assert.equal(prepare()(read, no).action, 'retain')
    grant.origins.set(id, new Set([...saved, ...grant.origins.get(s.b.trace.digest)]))
    assert.equal(prepare()(read, no).action, 'retain')
    grant.origins.set(id, saved)
  }
  grant.origins.delete(s.b.trace.digest)
  assert.equal(prepare()(read, no).action, 'retain')
})

test('check receipts bind the exact pair, revision, authorization and source map', t => {
  const s = setup(t, 'challenge-binding')
  const { c, grant, read, proof, prepare } = challengeFixture(s)
  let old
  assert.equal(prepare()(read, check => old = proof(check)).action, 'revert')
  for (const change of [{ verifier: c.receiverGroup }, { checkDigest: sha256('wrong') },
                         { validFromMs: Date.now()+60000 }, { expiresAtMs: Date.now() }]) {
    assert.equal(prepare()(read, key => ({ ...proof(key), ...change })).action, 'hold')
  }
  c.prior = sha256('another prior')
  assert.throws(() => prepare()(read, proof), /unavailable/)
  grant.challengeDigest = evidenceChallengeDigest(c)
  assert.equal(prepare()(read, () => old).action, 'hold')
  assert.equal(prepare()(read, key => {
    grant.origins.set(s.b.trace.digest, new Set([sha256('corrected source')]))
    return proof(key)
  }).action, 'hold')
  c.witnessContent = sha256('different rendering')
  grant.challengeDigest = evidenceChallengeDigest(c)
  assert.equal(prepare()(read, () => assert.fail()).action, 'retain')
  c.verifier = c.reviewers[0]
  assert.throws(prepare, /Mismatched/)
})

test('both plans need separate grants, unchanged at release even after peer callbacks', t => {
  const s = setup(t, 'challenge-grant')
  for (const change of [g => g.readable = new Set(), g => g.maxBytes = 0,
      g => g.maxDepth = 'L0', g => g.expiresAtMs = Date.now(), g => g.policyDigest = sha256('other'),
      g => g.receiverDigest = sha256('foreign'), g => g.allowedSections = new Set(['card'])]) {
    const f = challengeFixture(s)
    change(f.grant.witness)
    assert.equal(f.prepare()(f.read, () => assert.fail()).action, 'retain')
    const g = challengeFixture(s)
    assert.equal(g.prepare()(g.read, key => {
      change(g.grant.witness)
      return g.proof(key)
    }).action, 'hold')
    const h = challengeFixture(s)
    let calls = 0
    assert.throws(() => h.prepare()(id => {
      calls++
      change(h.grant.material)
      return h.read(id)
    }, h.proof), /unavailable/)
    assert.equal(calls, 1)
  }
})

test('a second SQLite connection can invalidate either lineage while verification runs', t => {
  for (const side of ['material', 'witness']) {
    const s = setup(t, 'challenge-revoke-' + side)
    const writer = new LocalEvidenceStore(s.path)
    t.after(() => writer.close())
    const f = challengeFixture(s)
    const attempt = () => f.prepare()(f.read, key => {
      revoke(writer, side === 'material' ? s.a.trace : s.b.trace)
      return f.proof(key)
    })
    if (side === 'material') assert.throws(attempt, /unavailable/)
    else assert.equal(attempt().action, 'hold')
  }
})

test('reassigning the same source set to different participants breaks the commitment', t => {
  const { grant, prepare, read, proof, c } = challengeFixture(setup(t, 'challenge-permute'))
  assert.equal(prepare()(read, key => {
    const [a, b] = c.reviewers
    const old = grant.origins.get(a)
    grant.origins.set(a, grant.origins.get(b))
    grant.origins.set(b, old)
    return proof(key)
  }).action, 'hold')
})

test('a distinct trace in a reused session or with an evidence gap is ineligible', t => {
  for (const variant of ['session', 'gap']) {
    const s = setup(t, 'challenge-' + variant)
    const src = source('fresh')
    const rebuild = ({ digest, ...body }, patch) => finalize({ ...body, ...patch })
    const report = variant === 'session' ? src.report : rebuild(src.report, {
      missing: [{ field: 'inputs', reason: 'not_recorded', consequence: 'cannot validate' }],
    })
    const sessionDigest = variant === 'session' ? s.a.episode.sessionDigest : src.episode.sessionDigest
    const episode = rebuild(src.episode, { sessionDigest, evidenceGapReportRef: ref(report) })
    const trace = rebuild(src.trace, { episodeDigest: episode.digest, source: { ...src.trace.source, sessionDigest } })
    const witness = revision('witness-' + variant, trace)
    put(s.store, [report, episode, trace, witness])
    review(s.store, witness)
    for (const item of [report, episode, trace, witness]) s.access.readable.add(item.digest)
    s.access.roots.add(witness.digest)
    const f = challengeFixture(s, witness)
    f.grant.origins.set(trace.digest, new Set([sha256('different identity')]))
    assert.equal(f.prepare()(f.read, () => assert.fail('ineligible witness')).action, 'retain')
  }
})

const change = name => ({ invocation: sha256(name), kind: 'change' })

function adviceFixture(s) {
  const { c, grant, proof } = challengeFixture(s)
  const p = { ...c, catalog:sha256('catalog'), state:sha256('state'),
    prior:[change('book')], contextual:[change('cancel')] }
  grant.origins.set(p.verifier,new Set([sha256('independent')]))
  const bind = () => {
    grant.challengeDigest = actionReviewDigest(p)
    return prepareActionReview(s.store,p,()=>grant)
  }
  const valid = key => ({...proof(key), prior:'refuted', contextual:'supported'})
  return { p,grant,bind,valid }
}

test('effect comparison preserves order, multiplicity, omissions and unknowns',()=>{
  const a=change('a'), b=change('b'), read={invocation:sha256('read'),kind:'read'}
  assert.equal(compareActionEffects([read,a],[a,read]),'same')
  assert.equal(compareActionEffects([a,b],[b,a]),'changed')
  assert.equal(compareActionEffects([a],[a,a]),'changed')
  assert.equal(compareActionEffects([a],[]),'changed')
  assert.equal(compareActionEffects([a],[{...a,kind:'read'}]),'unknown')
  assert.equal(compareActionEffects([],[{...a,kind:'unknown'}]),'unknown')
  assert.throws(()=>compareActionEffects([],[{...a,outcome:1}]))
  assert.throws(()=>compareActionEffects([],[{...a,invocation:'call body'}]))
})

test('changing effects needs paired independent evidence and a single-use review', t=>{
  const {p,bind,valid} = adviceFixture(setup(t,'action-review'))
  const no=()=>assert.fail('unexpected request')
  const run=bind()
  const result=run((...args)=>{
    assert.equal(args.length,1)
    assert.match(args[0],/^sha256:[a-f0-9]{64}$/)
    return valid(args[0])
  })
  assert.deepEqual(result,{status:'corroborated',comparison:'changed',checks:1})
  assert.throws(()=>run(no),/Closed/)
  for(const prior of ['supported','unknown','refuted']) {
    for(const contextual of ['supported','unknown','refuted']) {
      const checked=bind()(k=>({...valid(k),prior,contextual}))
      assert.equal(checked.status,prior==='refuted' && contextual==='supported' ? 'corroborated' : 'hold')
    }
  }
  assert.equal(bind()(()=>null).status,'hold')
  p.contextual=[{...change('read'),kind:'read'},...p.prior]
  assert.deepEqual(bind()(no),{status:'unchanged',comparison:'same',checks:0})
  p.contextual=[{...change('read'),kind:'unknown'}]
  assert.deepEqual(bind()(no),{status:'hold',comparison:'unknown',checks:0})
})

test('wrong grants, expired evidence, stale context and copied verifiers cannot corroborate', t=>{
  const {p,grant,bind,valid}=adviceFixture(setup(t,'action-binding'))
  const no=()=>assert.fail('unexpected request')
  const independent=grant.origins.get(p.verifier)
  grant.origins.delete(p.verifier)
  assert.equal(bind()(no).status,'hold')
  grant.origins.set(p.verifier,grant.origins.get(p.reviewers[0]))
  assert.equal(bind()(no).status,'hold')
  grant.origins.set(p.verifier,independent)
  for(const invalid of [{expiresAtMs:1},{validFromMs:Date.now()+300000},
    {verifier:sha256('wrong')},{checkDigest:sha256('wrong')}]){
    assert.equal(bind()(k=>({...valid(k),...invalid})).status,'hold')
  }
  let old
  bind()(k=>{old=valid(k);return old})
  for(const mutate of [
    ()=>p.state=sha256('new-state'), ()=>p.catalog=sha256('new-catalog'),
    ()=>p.contextual.push({...change('later'),kind:'read'}),
    ()=>p.contextual.push(change('replace')), ()=>p.contextual.reverse(),
    ()=>p.nonce=sha256('fresh-nonce'),
  ]){
    const before=actionReviewDigest(p)
    mutate()
    assert.notEqual(actionReviewDigest(p),before)
    assert.equal(bind()(()=>old).status,'hold')
  }
  const run=bind()
  grant.challengeDigest=sha256('wrong grant')
  assert.throws(()=>run(no),/unavailable/)
  assert.equal(bind()(k=>{
    grant.origins.set(p.verifier,new Set([sha256('switched')]))
    return valid(k)
  }).status,'hold')
})

test('revoking evidence from another SQLite connection during an action check invalidates it', t=>{
  for(const side of ['material','witness']){
    const s=setup(t,'action-revoke-'+side)
    const writer=new LocalEvidenceStore(s.path)
    t.after(()=>writer.close())
    const {bind,valid}=adviceFixture(s)
    const attempt=()=>bind()(key=>{
      revoke(writer,side==='material'?s.a.trace:s.b.trace)
      return valid(key)
    })
    if(side==='material') assert.throws(attempt,/unavailable/)
    else assert.equal(attempt().status,'hold')
  }
})
