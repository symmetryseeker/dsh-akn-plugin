import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { build } from 'esbuild'

const dir = mkdtempSync(join(tmpdir(), 'aen-private-reuse-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const bundle = join(dir, 'fixture.cjs')
await build({
  define: { 'import.meta.url': JSON.stringify(import.meta.url) },
  stdin: { contents: `
    export { LocalEvidenceStore, searchLocalExperiences } from '@aen/local-store'
    export { createContextPlan, createTaskCapsule, createFeedbackEvent, decideReuse,
      injectContextPlan, LocalStoreExperienceSource } from '@aen/client'
    export { digestContent, finalizeProtocolObject, selectMvpExperienceCandidates, sha256 } from '@aen/protocol'
    export { registerLearnTool } from './apps/aen/src/learn.ts'
    export { recordNote } from './apps/aen/src/notes.ts'
    export { hasPriorInjection, reuseReport, saveFeedback, withMeasurement } from './apps/aen/src/outcomes.ts'
    export { capabilitySelectors } from './apps/mcp/src/note-input.ts'
  `, resolveDir: process.cwd() },
  tsconfig: 'tsconfig.json', platform: 'node', target: 'node22', format: 'cjs', bundle: true, outfile: bundle,
})
const { LocalEvidenceStore, searchLocalExperiences, createContextPlan, createTaskCapsule, createFeedbackEvent,
  decideReuse, injectContextPlan, LocalStoreExperienceSource, digestContent, finalizeProtocolObject, selectMvpExperienceCandidates, sha256,
  registerLearnTool, recordNote, hasPriorInjection, reuseReport, saveFeedback, withMeasurement, capabilitySelectors,
} = createRequire(import.meta.url)(bundle)

const run = JSON.parse(readFileSync('examples/learning.json', 'utf8'))
const note = { family: run.family, title: run.task, strategy: '提交超时后先核对。', avoid: '无权限时停止。',
  riskClass: 'read_only', requiredCapabilities: ['status.read'] }
const scope = { query: '提交超时', task: { taxonomy: [note.family], riskClass: note.riskClass },
  context: { capabilities: capabilitySelectors(note.requiredCapabilities) }, limit: 1 }
const capsule = createTaskCapsule({ ...scope.task, abstractIntent: scope.query,
  constraints: [], acceptanceTraits: [], omittedSensitiveFields: ['rawPrompt'] })

function fixture(t) {
  const store = new LocalEvidenceStore(':memory:')
  t.after(() => store.close())
  const review = (selector, state = 'approved_private') => store.recordExperienceReview({
    selector, state, reviewerActorId: 'urn:aen:operator',
  })
  const manual = (changes = {}) => {
    const digest = recordNote(store, { ...note, ...changes })
    review(digest)
    return digest
  }
  let learn
  registerLearnTool({ registerTool(name, spec, handler) {
    learn = async (input = run) => JSON.parse((await handler(spec.inputSchema.parse(input))).content[0].text)
  } }, store)
  const search = (options = {}, secondary) =>
    searchLocalExperiences(store, { ...scope, ...options }, new Date(), undefined, secondary).cards
  const top = (...args) => search(...args)[0]?.digest
  async function inject(digest) {
    const [card] = searchLocalExperiences(store, scope, new Date(), e => e.digest === digest).cards
    const plan = createContextPlan(capsule, [{ ...card, availableSections: ['card', 'recipe'] }], { estimatedMaxTokens: 4096 })
    const [observation] = await injectContextPlan({
      plan, source: new LocalStoreExperienceSource(store),
      inject: () => ({ injectedSections: ['recipe'] }), record() {},
    })
    return observation
  }
  const put = (...objects) => store.putBatch({ objects: objects.map(object => ({ object })) })
  return { store, manual, learn, review, search, top, inject, put }
}

function adoption(injectionObservation, checks = {}) {
  return withMeasurement(createFeedbackEvent({ experienceRef: injectionObservation.experienceRef,
    decision: 'adopted', injectionObservation }), { runId: randomUUID(), before: false, after: true, ...checks })
}

test('an approved traced recovery wins one comparable slot without upgrading evidence or rewarding repeat reports', async t => {
  const { store, manual, learn, review, search, top } = fixture(t)
  const plain = manual()
  const { digest } = await learn()
  assert.equal(top(), plain)
  review(digest)
  assert.equal(store.searchExperiences(scope.query, 1)[0].digest, plain)
  const [winner] = search()
  assert.equal(winner.digest, digest)
  assert.match(winner.scoreExplanation.join(' '), /reported recovery/)
  assert.equal(winner.maxEvidenceLevel, 'H0')
  assert.equal(decideReuse(winner, { localChecks: 'passed' }).decision, 'verify')
  assert.equal(createContextPlan(capsule, search({ limit: 2 }), { maxExperiences: 1, estimatedMaxTokens: 4096 })
    .selections[0].experienceRef.digest, digest)
  assert.equal((await learn()).sourceAdded, false)
  assert.equal((await learn({ ...run, task: '提交超时后复查服务端结果' })).reportedCorrections, 2)
  assert.deepEqual(search()[0].scoreExplanation, winner.scoreExplanation)
  assert.equal(reuseReport(store).measuredRuns, 0)
  review(digest, 'rejected')
  assert.equal(top(), plain)
})

test('a measured correction outranks a traced recovery until rollback, with no credit for votes or unchanged success', async t => {
  const { store, manual, learn, review, search, top, inject } = fixture(t)
  const plain = manual()
  const { digest } = await learn()
  review(digest)
  const observation = await inject(plain)
  const { experienceRef } = observation
  for (let i = 0; i < 4; i++) {
    const event = createFeedbackEvent({ experienceRef, decision: 'viewed', outcome: 'helpful' })
    saveFeedback(store, withMeasurement(event, { runId: randomUUID(), before: false, after: true }))
  }
  saveFeedback(store, adoption(observation, { before: true }), observation)
  assert.equal(top(), digest)
  const receipt = await inject(plain)
  const runId = randomUUID()
  saveFeedback(store, adoption(receipt, { runId }), receipt)
  assert.equal(top(), plain)
  assert.match(search()[0].scoreExplanation.join(' '), /retained adoption/)
  assert.equal(reuseReport(store, plain).summary.corrected, 1)
  saveFeedback(store, withMeasurement(createFeedbackEvent({ experienceRef, decision: 'rolled_back' }), { runId }))
  assert.equal(top(), digest)
  const blocked = search({ limit: 2 })[1]
  assert.equal(blocked.digest, plain)
  assert.equal(decideReuse(blocked).decision, 'reject')
  assert.equal(reuseReport(store, plain).summary.corrected, 0)
})

test('an adopted failure cancels the preference even when earlier recovery and a successful adoption exist', async t => {
  const { store, manual, learn, review, top, inject } = fixture(t)
  const plain = manual()
  const { digest } = await learn()
  review(digest)
  const good = await inject(digest)
  saveFeedback(store, adoption(good), good)
  assert.equal(top(), digest)
  const bad = await inject(digest)
  saveFeedback(store, adoption(bad, { after: false }), bad)
  assert.equal(top(), plain)
  await learn({ ...run, task: '提交超时后核对' })
  assert.equal(top(), plain)
})

test('an invalid or ambiguous adoption cancels even a traced preference for this revision', async t => {
  for (const mode of ['missing', 'content', 'receipt', 'same-run', 'other-revision']) {
    const { store, manual, learn, review, top, search, inject, put } = fixture(t)
    const plain = manual()
    const { digest } = await learn()
    review(digest)
    assert.equal(top(), digest)
    const observation = await inject(digest)
    const runId = randomUUID()
    const good = adoption(observation, { runId })
    if (mode === 'missing') put(good)
    else if (mode === 'content') {
      const wrong = finalizeProtocolObject({ ...digestContent(observation), contentDigests: [sha256('x'), observation.contentDigests[1]] })
      put(wrong, adoption(wrong))
    } else {
      put(observation, good)
      assert.match(search()[0].scoreExplanation.join(' '), /retained adoption/)
      if (mode === 'receipt') {
        put(adoption(observation))
        assert.equal(reuseReport(store, digest).ambiguousReceiptRuns, 2)
      } else {
        const experienceRef = store.getByDigest(mode === 'same-run' ? digest : plain)
        put(withMeasurement(createFeedbackEvent({ experienceRef, decision: 'viewed' }), { runId }))
        assert.equal(reuseReport(store, digest).duplicateRuns, 1)
      }
    }
    assert.equal(top(), plain, mode)
    const edited = recordNote(store, { supersedes: digest, tags: ['状态'] })
    review(edited)
    assert.equal(store.localLearningSupport(store.getByDigest(edited)), 1)
    assert.equal(top(), plain, mode + ' after tag edit')
  }
})

test('a failed adoption follows its trace through edits, but not into a genuinely new strategy', async t => {
  const { store, manual, learn, review, top, inject } = fixture(t)
  const plain = manual()
  const { digest } = await learn()
  review(digest)
  const observation = await inject(digest)
  saveFeedback(store, adoption(observation, { after: false }), observation)
  assert.equal(reuseReport(store, digest).summary.unchangedFail, 1)
  const edited = recordNote(store, { supersedes: digest, tags: ['状态'] })
  review(edited)
  assert.equal(store.localLearningSupport(store.getByDigest(edited)), 1)
  assert.equal(top(), plain)
  const renamed = recordNote(store, { supersedes: edited, title: '提交超时后核验服务端确认的成功记录' })
  review(renamed)
  assert.equal(top(), plain)
  assert.equal(reuseReport(store, renamed).measuredRuns, 0)
  const changed = manual({ supersedes: renamed, strategy: '读取处理结果并人工核对原始条件。' })
  assert.equal(store.localLearningSupport(store.getByDigest(changed)), 0)
  const verified = await inject(changed)
  saveFeedback(store, adoption(verified), verified)
  assert.equal(top(), changed)
})

test('an editorial revision inherits a trace but never the previous measured success', async t => {
  const { store, manual, learn, review, search, inject } = fixture(t)
  manual()
  const { digest } = await learn()
  review(digest)
  const observation = await inject(digest)
  saveFeedback(store, adoption(observation), observation)
  assert.match(search()[0].scoreExplanation.join(' '), /retained adoption/)
  const edited = recordNote(store, { supersedes: digest, tags: ['状态'] })
  review(edited)
  assert.equal(search()[0].digest, edited)
  assert.match(search()[0].scoreExplanation.join(' '), /reported recovery/)
  assert.equal(reuseReport(store, digest).summary.corrected, 1)
  assert.equal(reuseReport(store, edited).measuredRuns, 0)
})

test('known private receipts require every fetched guidance digest, while independent task results remain visible', async t => {
  const { store, manual, inject, put } = fixture(t)
  const digest = manual()
  const observation = await inject(digest)
  assert.deepEqual(observation.fetchedSections, ['card', 'recipe'])
  for (const section of ['card', 'recipe', 'both']) {
    const receipt = finalizeProtocolObject({ ...digestContent(await inject(digest)),
      contentDigests: observation.contentDigests.map((value, i) =>
        section === 'both' || observation.fetchedSections[i] === section ? sha256('bad') : value) })
    const event = adoption(receipt, { extraCost: 1 })
    assert.throws(() => saveFeedback(store, event, receipt), /Invalid or mismatched/)
    put(receipt, event)
    assert.equal(hasPriorInjection(store, event), false)
  }
  for (const report of [reuseReport(store, digest), reuseReport(store)]) {
    assert.equal(report.adopted, 3)
    assert.equal(report.adoptedWithInjection, 0)
    assert.equal(report.injected, 0)
    assert.deepEqual(report.stages, { measured: 3, fetched: 0, injected: 0, adopted: 0, retained: 0, rolledBack: 0 })
    assert.equal(report.summary.corrected, 0)
    assert.equal(report.summary.unobserved, 3)
    assert.equal(report.summary.observedCost, 3)
    assert.equal(report.taskSummary.corrected, 3)
    assert.equal(report.withoutAdoptionSummary.corrected, 3)
  }
})

test('a second owner with altered content still conflicts with the genuine receipt, even outside the cohort', async t => {
  const { store, manual, learn, review, top, inject, put } = fixture(t)
  const plain = manual()
  const { digest } = await learn()
  review(digest)
  const original = await inject(digest)
  const runIds = [randomUUID(), randomUUID()]
  saveFeedback(store, adoption(original, { runId: runIds[0] }), original)
  const altered = finalizeProtocolObject({ ...digestContent(original), contentDigests: [sha256('bad'), sha256('bad')] })
  put(altered, adoption(altered, { runId: runIds[1] }))
  const report = reuseReport(store, digest)
  assert.equal(report.ambiguousReceiptRuns, 2)
  assert.equal(report.summary.corrected, 0)
  assert.equal(report.taskSummary.corrected, 2)
  for (const id of runIds) {
    const scoped = reuseReport(store, undefined, { runIds: [id] })
    assert.equal(scoped.ambiguousReceiptRuns, 1)
    assert.equal(scoped.summary.corrected, 0)
  }
  assert.equal(top(), plain)
})

test('unavailable historical and peer content keep structural receipt verification', async t => {
  const { store, manual, inject } = fixture(t)
  const observation = await inject(manual())
  for (const id of ['urn:aen:note:legacy', 'urn:aen:peer:unavailable']) {
    const experienceRef = { experienceId: id, revision: 1, digest: sha256(id) }
    const receipt = finalizeProtocolObject({ ...digestContent(observation), experienceRef })
    const event = adoption(receipt)
    saveFeedback(store, event, receipt)
    assert.equal(hasPriorInjection(store, event), true)
    assert.equal(reuseReport(store, experienceRef.digest).summary.corrected, 1)
  }
})

test('without valid signals the existing sparse ranking and explanations are preserved', async t => {
  const { store, manual, search, inject, put } = fixture(t)
  manual()
  manual({ strategy: '查看服务端的状态。' })
  const third = manual({ strategy: '检查本地回执。核对请求的进度。' })
  const hits = store.searchExperiences(scope.query, 3)
  const expected = selectMvpExperienceCandidates(hits.map(({ digest }, recallRank) => ({
    experience: store.getByDigest(digest), compatibility: 'compatible', evidence: 'H0', recallRank,
  })), 3)
  const original = search({ limit: 3 })
  assert.deepEqual(original.map(c => c.digest), expected.map(c => c.experience.digest))
  for (const [i, card] of original.entries()) {
    assert.deepEqual(card.scoreExplanation.slice(-expected[i].scoreExplanation.length), expected[i].scoreExplanation)
    assert.ok(!card.scoreExplanation.some(reason => reason.includes('Comparable private notes')))
  }
  const observation = await inject(third)
  const experienceRef = observation.experienceRef
  put(observation, createFeedbackEvent({ experienceRef, decision: 'adopted', outcome: 'helpful', injectionObservation: observation }),
    createFeedbackEvent({ experienceRef, decision: 'viewed', sharingScope: 'team', outcome: 'helpful' }))
  saveFeedback(store, withMeasurement(createFeedbackEvent({ experienceRef, decision: 'rejected' }),
    { runId: randomUUID(), before: false, after: true }))
  assert.deepEqual(search({ limit: 3 }), original)
})

test('a recovery never displaces exact or dual-input hits, crosses scope boundaries or restores filtered notes', async t => {
  const { manual, learn, review, top, search } = fixture(t)
  const exact = manual({ title: scope.query, strategy: '提交超时。核对报表。' })
  const { digest } = await learn()
  review(digest)
  assert.equal(top(), exact)
  assert.equal(top({}, '报表'), exact)
  assert.deepEqual(search({ context: { capabilities: [] } }), [])
  assert.deepEqual(search({ task: { ...scope.task, taxonomy: ['math'] } }), [])
  assert.deepEqual(search({ policy: { minEvidenceLevel: 'H1' } }), [])
  review(exact, 'rejected')
  const otherScope = manual({ requiredCapabilities: [] })
  assert.equal(top(), otherScope)
  review(otherScope, 'rejected')
  const otherRisk = manual({ riskClass: 'reversible_write' })
  assert.equal(top(), digest)
  assert.equal(top({ task: { ...scope.task, riskClass: 'reversible_write' } }), otherRisk)
})
