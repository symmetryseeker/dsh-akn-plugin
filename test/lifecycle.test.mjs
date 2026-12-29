import { after, test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { build } from 'esbuild'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import canonicalize from 'canonicalize'
import {
  auditRecommendationLifecycle, auditRecommendationWindow, auditStoredRecommendation, bindRecommendationPlan, createContextPlan,
  createFeedbackEvent, createTaskCapsule, injectContextPlan, recommendationDecisionDigest, withMeasurement,
} from '../dist/client.js'

const dir = mkdtempSync(join(tmpdir(), 'aen-journal-'))
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 4 }))
const bundle = join(dir, 'fixture.cjs')
await build({
  define: { 'import.meta.url': JSON.stringify(import.meta.url) },
  stdin: { contents: "export { LocalEvidenceStore, saveFeedback } from '@aen/local-store'", resolveDir: process.cwd() },
  tsconfig: 'tsconfig.json', platform: 'node', target: 'node22', format: 'cjs', bundle: true, outfile: bundle,
})
const { LocalEvidenceStore, saveFeedback } = createRequire(import.meta.url)(bundle)

const hash = x => 'sha256:' + createHash('sha256').update(x).digest('hex')
const at = second => new Date(Date.UTC(2026, 7, 20, 0, 0, second)).toISOString()
const capsule = createTaskCapsule({
  now: at(0), taxonomy: ['software-engineering'], abstractIntent: 'Check status', riskClass: 'read_only',
  constraints: [], acceptanceTraits: [], omittedSensitiveFields: ['rawPrompt'],
})
const card = {
  experienceId: 'urn:example:status', revision: 1, digest: hash('revision'),
  title: 'Timeout', summary: 'Read status.', intendedUseSummary: ['Timeout'],
  outOfScopeSummary: [], knownFailureSummary: [], safetyLabels: [], sourceSummary: 'fixture',
  taskFamilies: ['software-engineering'], scoreExplanation: ['Matched'],
  compatibility: 'compatible', maxEvidenceLevel: 'H2', negativeCaseSummary: 'No status endpoint.',
  availableSections: ['card', 'cases'], estimatedSectionTokens: { card: 100, cases: 100 },
}
const design = {
  scopeDigest: hash('scope'), receiverDigest: hash('receiver'), stratumDigest: hash('tasks'),
  policyDigest: hash('fixed'), evaluatorDigest: hash('external'), pushProbability: 0.5,
  values: { correction: 1, regression: 1.5 },
}
const ref = { revisionDigest: card.digest, claimId: 'retry' }
function assignment(i, reason = 'recommended') {
  return {
    opportunityId: 'abc01234-0000-4000-8000-00000000000' + i, capsuleDigest: capsule.digest, assignedAt: at(0),
    arm: reason === 'control' ? 'pull' : 'push', candidates: [ref], selected: reason === 'recommended' ? ref : null,
    reason,
  }
}
const rows = [assignment(0, 'control'), assignment(1), assignment(2), assignment(3), assignment(4),
  assignment(5), assignment(6), assignment(7, 'withheld')]
const key = i => recommendationDecisionDigest(design, rows[i])
const window = {
  design, assignments: rows, asOf: at(9),
  receipts: [0, 1].map(i => ({ decisionDigest: key(i), receivedAt: at(6), passed: i === 1, cost: 0.25 })),
}
const audit = (events, asOf = window.asOf) => auditRecommendationLifecycle({ ...window, asOf }, events)
const event = (i, kind, second, fields = {}) => ({ decisionDigest: key(i), receivedAt: at(second), kind, ...fields })
const original = (purpose = 'adopt') => createContextPlan(capsule, [card], {
  estimatedMaxTokens: 1024, purpose, policyDigest: design.policyDigest,
  checksByDigest: { [card.digest]: { localChecks: 'passed' } },
})
const bind = (i, purpose) => bindRecommendationPlan(design, rows[i], original(purpose))
const delivered = (i, plan = bind(i)) => event(i, 'delivered', 1, { plan })
const opened = i => event(i, 'opened', 2)
async function inject(i, injectedSections = ['card', 'cases'], plan = bind(i)) {
  const [observation] = await injectContextPlan({
    plan, now: at(3),
    source: { async read(experienceRef) {
      return { experienceRef, sections: { card: 'check', cases: [{ negative: { outcomeSummary: 'missing' } }] } }
    } },
    async inject() { return { injectedSections } },
    record() {},
  })
  return event(i, 'injection', 3, { observation })
}
function response(i, decision, injection, measurement = {}, options = {}) {
  const second = decision === 'rolled_back' ? 7 : 4
  const base = createFeedbackEvent({
    experienceRef: original().selections[0].experienceRef, decision, now: at(second),
    injectionObservation: injection?.observation, ...options,
  })
  const feedback = withMeasurement(base, { runId: rows[i].opportunityId, ...measurement })
  return event(i, 'feedback', second, { feedback })
}
function redigest({ digest, ...body }, changes) {
  const payload = { ...body, ...changes }
  return { ...payload, digest: hash(canonicalize(payload)) }
}

test('only an actual host receipt counts as injection and only independent grades affect the full roster', async () => {
  const injected = await inject(1)
  const events = [
    delivered(1), opened(1), injected, response(1, 'adopted', injected, { before: false, after: false }),
    event(2, 'undelivered', 1), delivered(3), delivered(4), response(4, 'rejected'),
    delivered(5), opened(5), await inject(5, []),
    // The sixth recommendation has no delivery receipt. The withheld task stays in the push arm.
  ]
  const snapshot = structuredClone(events)
  const result = audit(events)
  assert.deepEqual(result.counts, {
    deliveryUnknown: 1, undelivered: 1, delivered: 4, opened: 2, emptyInjection: 1,
    injected: 1, adopted: 1, rejected: 1, rolledBack: 0, harmful: 0,
  })
  assert.deepEqual(result.review, [])
  assert.deepEqual(result.evaluation, auditRecommendationWindow(window))
  assert.equal(result.evaluation.arms.push.total, 7)
  assert.equal(result.evaluation.arms.push.passed, 1)
  assert.equal(result.evaluation.arms.push.missing, 6)
  assert.deepEqual(events, snapshot)
})

test('a late rollback flags the decision without retroactively changing either adoption or the final grade', async () => {
  const injected = await inject(1)
  const prefix = [delivered(1), opened(1), injected, response(1, 'adopted', injected, { before: false })]
  const rollback = { ...response(1, 'rolled_back', undefined, { before: false }, { outcome: 'harmful' }), receivedAt: at(12) }
  const log = [...prefix, rollback]
  assert.deepEqual(audit(log), audit(prefix))
  const result = audit(log, at(12))
  assert.equal(result.counts.adopted, 1)
  assert.equal(result.counts.rolledBack, 1)
  assert.equal(result.counts.harmful, 1)
  assert.deepEqual(result.review, [key(1)])
  assert.deepEqual(result.evaluation, audit(prefix).evaluation)
  assert.throws(() => audit([...log, rollback], at(12)))
  assert.throws(() => audit([...prefix, response(1, 'rolled_back', undefined, { before: true })]))
})

test('helpful self-reports do not supply a missing grade or a missing cost', async () => {
  const injected = await inject(2)
  const report = response(2, 'adopted', injected, { before: false, after: true, extraCost: 0 }, { outcome: 'helpful' })
  const result = audit([delivered(2), opened(2), injected, report])
  assert.equal(result.counts.adopted, 1)
  assert.deepEqual(result.evaluation, audit([]).evaluation)
  assert.equal(result.evaluation.bounds.net, null)
})

test('two tasks with the same capsule, policy and revision cannot exchange plans, receipts or feedback', async () => {
  const first = await inject(1)
  const second = await inject(2)
  assert.notEqual(first.observation.planId, second.observation.planId)
  assert.throws(() => bind(0))
  assert.throws(() => bind(7))
  assert.throws(() => bindRecommendationPlan({ ...design, policyDigest: hash('other') }, rows[1], original()))
  assert.throws(() => bindRecommendationPlan(design, { ...rows[1], capsuleDigest: hash('other') }, original()))
  assert.throws(() => audit([delivered(1, original())]))
  assert.throws(() => audit([delivered(1, bind(2))]))
  assert.throws(() => audit([delivered(1), opened(1), { ...second, decisionDigest: key(1) }]))
  const events = [delivered(1), opened(1), first]
  assert.throws(() => audit([...events, response(1, 'adopted', second)]))
  assert.throws(() => audit([...events, response(1, 'adopted', first, { runId: rows[2].opportunityId })]))
  const swapped = redigest(second.observation, { injectionId: first.observation.injectionId })
  assert.throws(() => audit([...events, delivered(2), opened(2), { ...second, observation: swapped }]))
})

test('adoption cannot be inferred from a verification plan, empty read, omitted counterexample or fabricated pointer', async () => {
  const plan = bind(1, 'verify')
  const verification = await inject(1, ['card', 'cases'], plan)
  assert.throws(() => audit([delivered(1, plan), opened(1), verification, response(1, 'adopted', verification)]))
  const injected = await inject(1)
  const prefix = [delivered(1), opened(1)]
  for (const changes of [
    { injectedSections: ['card'] }, { injectedSections: ['cases', 'cases'] }, { contentDigests: [] },
    { injectedSections: ['recipe', 'cases'] }, { estimatedTokens: 10000 }, { createdAt: at(4) },
  ]) assert.throws(() => audit([...prefix, { ...injected, observation: redigest(injected.observation, changes) }]))
  const empty = await inject(1, [])
  const adoption = response(1, 'adopted', injected)
  const forged = redigest(adoption.feedback, { reasonCodes: ['context_injection:' + empty.observation.digest] })
  assert.throws(() => audit([...prefix, empty, { ...adoption, feedback: forged }]))
  assert.throws(() => audit([...prefix, injected, { ...adoption, feedback: { ...adoption.feedback, outcome: 'helpful' } }]))
  assert.throws(() => audit([...prefix, injected, { ...adoption, feedback: redigest(adoption.feedback, { sharingScope: 'team' }) }]))
})

test('orphan, duplicate, reordered and terminal events do not advance a trace', async () => {
  const injected = await inject(1)
  const rejected = response(1, 'rejected', undefined, {}, { outcome: 'harmful' })
  assert.deepEqual(audit([delivered(1), rejected]).review, [key(1)])
  for (const log of [
    [event(7, 'undelivered', 1)], [event(0, 'undelivered', 1)], [opened(1)], [delivered(1), injected],
    [delivered(1), delivered(1)], [delivered(1), opened(1), opened(1)],
    [event(1, 'undelivered', 1), delivered(1)], [delivered(1), response(1, 'rolled_back')],
    [delivered(1), rejected, response(1, 'rolled_back')], [delivered(1), rejected, rejected],
    [delivered(1), opened(1), injected, injected], [delivered(1), { ...opened(1), receivedAt: at(0) }],
    [delivered(1), { ...rejected, receivedAt: at(2) }], [delivered(1), { ...opened(1), rawTask: 'unwanted' }],
  ]) assert.throws(() => audit(log))
})

const request = { windowId: '42e58a88-fb85-4c26-af2d-0360e887ce99', design, assignments: rows, asOf: at(9) }

async function journal(t, name) {
  const file = join(dir, name + '.sqlite')
  const store = new LocalEvidenceStore(file)
  t.after(() => store.close())
  const plan = bind(1)
  const injected = await inject(1)
  const adopted = response(1, 'adopted', injected)
  const rollback = response(1, 'rolled_back', undefined, {}, { outcome: 'harmful' })
  store.putBatch({ objects: [{ object: plan }] })
  saveFeedback(store, adopted.feedback, injected.observation)
  saveFeedback(store, rollback.feedback)
  const readable = new Set([card.digest, capsule.digest, plan.digest, injected.observation.digest,
    adopted.feedback.digest, rollback.feedback.digest])
  const access = { scopeDigest: design.scopeDigest, receiverDigest: design.receiverDigest, readable }
  const append = [
    event(1, 'delivered', 1, { objectDigest: plan.digest }), opened(1),
    event(1, 'injection', 3, { objectDigest: injected.observation.digest }),
    event(1, 'feedback', 4, { objectDigest: adopted.feedback.digest }),
    ...window.receipts.map(r => ({ kind: 'grade', ...r })),
  ]
  const late = event(1, 'feedback', 12, { objectDigest: rollback.feedback.digest })
  const run = (changes, grant = access) => auditStoredRecommendation(store, { ...request, ...changes }, grant)
  return { file, store, plan, access, run, append, late }
}

test('a sealed roster survives a fresh process, exact retries, delayed rollback and another writer', async t => {
  const { file, run, append, access, late } = await journal(t, 'restart')
  assert.throws(() => run(), /unavailable/)
  const first = run({ append })
  assert.equal(first.result.counts.adopted, 1)
  assert.equal(first.result.counts.rolledBack, 0)
  assert.deepEqual(first.result.evaluation, auditRecommendationWindow(window))
  assert.deepEqual(run({ append }), first)
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { createRequire } from 'node:module'
    import { readFileSync } from 'node:fs'
    import { auditStoredRecommendation } from './dist/client.js'
    const { LocalEvidenceStore } = createRequire(import.meta.url)(process.argv[1])
    const { request, access } = JSON.parse(readFileSync(0, 'utf8'))
    const store = new LocalEvidenceStore(process.argv[2])
    access.readable = new Set(access.readable)
    console.log(JSON.stringify(auditStoredRecommendation(store, request, access)))
    store.close()
  `, bundle, file], {
    input: JSON.stringify({ request, access: { ...access, readable: [...access.readable] } }),
    encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
  })
  assert.deepEqual(JSON.parse(output), first)
  const other = new LocalEvidenceStore(file)
  t.after(() => other.close())
  const final = auditStoredRecommendation(other, { ...request, asOf: at(12), append: [...append, late] }, access)
  assert.notEqual(first.head, final.head)
  assert.deepEqual(final.result.review, [key(1)])
  assert.equal(final.result.counts.adopted, 1)
  assert.equal(final.result.counts.rolledBack, 1)
  assert.deepEqual(final.result.evaluation, first.result.evaluation)
  assert.deepEqual(run(), first)
  assert.deepEqual(run({ append }), first)
  assert.deepEqual(run({ asOf: at(12) }), final)
  assert.throws(() => run({ asOf: at(10), append: [] }), /backdate/)
  assert.throws(() => run({ asOf: at(12), append: [] }), /Conflicting/)
})

test('a bad receipt rolls back the batch, including earlier valid entries, without changing the roster', async t => {
  const { run, append, late, access } = await journal(t, 'atomic')
  const initial = run({ asOf: at(0), append: [] })
  const grade = append.at(-1)
  assert.throws(() => run({ append: [...append, { ...grade, passed: false }] }), /duplicate/)
  assert.throws(() => run({ append: [...append, late] }), /after checkpoint/)
  assert.throws(() => run({ append: [...append, { ...grade, rawTask: 'unwanted' }] }))
  const absent = hash('not stored')
  access.readable.add(absent)
  assert.throws(() => run({ append: [...append, event(2, 'delivered', 8, { objectDigest: absent })] }), /unavailable/)
  assert.throws(() => run({ append: [append[0], opened(1), { ...append[2], objectDigest: append[0].objectDigest }] }))
  assert.throws(() => run({ append: [opened(1)] }), /Missing delivery/)
  assert.throws(() => run(), /unavailable/)
  assert.deepEqual(run({ asOf: at(0) }), initial)
  assert.throws(() => run({ assignments: rows.slice(1), append }), /unavailable/)
  assert.throws(() => run({ design: { ...design, policyDigest: hash('changed') }, append }), /unavailable/)
  const final = run({ append })
  assert.equal(final.result.counts.injected, 1)
  assert.deepEqual(final.result.evaluation, auditRecommendationWindow(window))
})

test('current permissions and deletion tombstones gate historical counts, even after body reimport', async t => {
  const { store, run, plan, access, append } = await journal(t, 'revoked')
  const first = run({ append })
  for (const field of ['receiverDigest', 'scopeDigest']) {
    assert.throws(() => run({}, { ...access, [field]: hash('other') }), /unavailable/)
  }
  for (const digest of [card.digest, capsule.digest, plan.digest, append[2].objectDigest, append[3].objectDigest]) {
    access.readable.delete(digest)
    assert.throws(() => run(), /unavailable/)
    assert.throws(() => run({ asOf: at(10), append: [] }), /unavailable/)
    access.readable.add(digest)
    assert.throws(() => run({ asOf: at(10) }), /unavailable/)
    assert.deepEqual(run(), first)
  }
  store.deleteObjectBody({ digest: plan.digest, reason: 'fixture withdrawal' })
  assert.throws(() => run(), /unavailable/)
  store.putBatch({ objects: [{ object: plan }] })
  assert.throws(() => run(), /unavailable/)
})

test('the journal contains pointers, not AEXP bodies, and rejects silent history edits', async t => {
  const { file, run, append } = await journal(t, 'integrity')
  run({ append })
  run({ asOf: at(11), append: [] })
  const db = new DatabaseSync(file)
  t.after(() => db.close())
  const data = db.prepare('SELECT batch_json FROM local_recommendation_log_v1 ORDER BY stamp').get()
  assert.deepEqual(JSON.parse(data.batch_json), append)
  assert.doesNotMatch(data.batch_json, /feedbackId|planId|injectionId|reasonCodes|claimId|opportunityId/)
  db.prepare("UPDATE local_recommendation_log_v1 SET batch_json = '[]' WHERE stamp = ?").run(Date.parse(at(9)))
  assert.throws(() => run({ asOf: at(11) }), /unavailable/)
})
