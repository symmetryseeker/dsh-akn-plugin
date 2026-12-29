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
  bindLookupPlan, createFeedbackEvent, createTaskCapsule, injectContextPlan, recommendationDecisionDigest, withMeasurement,
  assessPairedRoute, pairedRouteDigest,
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

const lookup = (i, sequence, trigger = 'agent') => event(i, 'lookup_request', 2, {
  requestId: 'e8b20bcb-a1c0-4ea5-8328-00000000000' + sequence, trigger,
})
const stop = (start, outcome, cost) => ({
  decisionDigest: start.decisionDigest, requestId: start.requestId, kind: 'lookup_stop', receivedAt: at(3), outcome, cost,
})
const close = (i, requests) => event(i, 'lookup_close', 5, { requests })
async function readLookup(j, i, start, cost, sections = ['card', 'cases'], source = original()) {
  const plan = bindLookupPlan(design, rows[i], start, source)
  const { observation } = await inject(i, sections, plan)
  j.store.putBatch({ objects: [{ object: plan }, { object: observation }] })
  j.access.readable.add(plan.digest)
  j.access.readable.add(observation.digest)
  return event(i, 'lookup_read', 3, {
    requestId: start.requestId, planDigest: plan.digest, observationDigest: observation.digest, cost,
  })
}

test('both arms can retrieve, including after an abstention, without a second debit or a change to the grades', async t => {
  const j = await journal(t, 'lookup')
  const pull = lookup(0, 0), linked = lookup(1, 1, 'recommendation'), retry = lookup(1, 2, 'unknown')
  const silent = lookup(7, 3)
  const controlRead = await readLookup(j, 0, pull, 0.25)
  const linkedRead = await readLookup(j, 1, linked, 0.125, [])
  const grades = rows.map((_, i) => event(i, 'grade', 6, { passed: i === 1, cost: 1 }))
  const append = [
    pull, controlRead, ...j.append.slice(0, 2), linked, retry, j.append[2], linkedRead,
    stop(retry, 'miss', 0.125), j.append[3], silent, stop(silent, 'failed', 0.625),
    ...rows.map((_, i) => close(i, [1, 2, 0, 0, 0, 0, 0, 1][i])), ...grades,
  ]
  const saved = j.run({ append })
  const { arms, incrementalLookupCost } = saved.result.lookups
  assert.equal(arms.pull.injected, 1)
  assert.equal(arms.push.read, 1)
  assert.equal(arms.push.injected, 0)
  assert.equal(arms.push.explicitZero, 5)
  assert.equal(arms.push.tasksWithRequests, 2)
  assert.equal(arms.push.failed, 1)
  assert.equal(arms.push.miss, 1)
  assert.deepEqual(arms.push.triggers.recommendation, {
    requests: 1, pending: 0, read: 1, injected: 0, knownCost: 0.125, missingCost: 0,
  })
  assert.equal(arms.pull.triggers.agent.injected, 1)
  assert.equal(arms.push.triggers.agent.knownCost, 0.625)
  assert.equal(arms.push.triggers.unknown.knownCost, 0.125)
  assert.equal(incrementalLookupCost, -0.125)
  assert.equal(saved.result.counts.injected, 1)
  assert.equal(saved.result.evaluation.incrementalCost, 0)
  const receipts = grades.map(({ kind, ...r }) => r)
  assert.deepEqual(saved.result.evaluation, auditRecommendationWindow({ ...window, receipts }))
  assert.deepEqual(j.run(), saved)
})

test('an open log, a pending request and an unpriced stop are distinct from explicit zero retrieval', async t => {
  const j = await journal(t, 'coverage')
  const first = lookup(0, 0)
  const initial = j.run({ asOf: at(2), append: [first] })
  assert.equal(initial.result.lookups.arms.pull.pending, 1)
  assert.equal(initial.result.lookups.arms.pull.triggers.agent.pending, 1)
  assert.equal(initial.result.lookups.arms.push.explicitZero, 0)
  assert.equal(initial.result.lookups.arms.push.meanCost, null)
  assert.throws(() => j.run({ append: [close(0, 1)] }), /Incomplete/)
  const append = [stop(first, 'skipped', null), ...rows.map((_, i) => close(i, i ? 0 : 1))]
  const { result } = j.run({ append })
  assert.equal(result.lookups.arms.pull.missingCost, 1)
  assert.equal(result.lookups.arms.pull.triggers.agent.missingCost, 1)
  assert.equal(result.lookups.arms.pull.pending, 0)
  assert.equal(result.lookups.arms.pull.skipped, 1)
  assert.equal(result.lookups.arms.push.meanCost, 0)
  assert.equal(result.lookups.incrementalLookupCost, null)
  assert.deepEqual(j.run({ asOf: at(2) }), initial)
})

test('request links, timing, unique outcomes, closure counts and itemized costs are enforced atomically', async t => {
  const j = await journal(t, 'lookup-errors')
  const a = lookup(0, 1), b = lookup(1, 2)
  const stopA = stop(a, 'miss', 0.2)
  const linked = lookup(1, 3, 'recommendation')
  for (const append of [
    [lookup(0, 1, 'recommendation')], [j.append[0], linked], [a, lookup(1, 1)],
    [a, { ...stopA, decisionDigest: key(1) }], [a, stopA, stop(a, 'failed', 0.2)],
    [a, { ...stopA, receivedAt: at(1) }], [close(0, 1)], [a, stopA, close(0, 0)],
    [close(0, 0), { ...a, receivedAt: at(6) }], [a, { ...stopA, cost: -1 }],
    [a, stopA, event(0, 'grade', 6, { passed: true, cost: 0.1 })], [{ ...b, rawQuery: 'private' }],
  ]) assert.throws(() => j.run({ append }))
  assert.throws(() => j.run(), /unavailable/)
  assert.throws(() => bindLookupPlan(design, rows[0], b, original()))
  assert.throws(() => bindLookupPlan(design, rows[0], lookup(0, 3, 'recommendation'), original()))
})

test('a pull cannot borrow another call or push receipt, and the new revision must still be readable on replay', async t => {
  const j = await journal(t, 'lookup-permissions')
  const a = lookup(1, 1), b = lookup(1, 2)
  const extra = { ...card, digest: hash('new lookup revision'), revision: 2 }
  const alternative = createContextPlan(capsule, [extra], { estimatedMaxTokens: 1024, policyDigest: design.policyDigest })
  const read = await readLookup(j, 1, a, 0.1, ['card', 'cases'], alternative)
  assert.throws(() => j.run({ append: [a, read] }), /unavailable/)
  j.access.readable.add(extra.digest)
  assert.throws(() => j.run({ append: [b, { ...read, requestId: b.requestId }] }), /another request/)
  assert.throws(() => j.run({ append: [a, { ...read, observationDigest: j.append[2].objectDigest }] }), /Injection/)
  const observation = j.store.getByDigest(read.observationDigest)
  const stolen = redigest(observation, { injectionId: j.store.getByDigest(j.append[2].objectDigest).injectionId })
  j.store.putBatch({ objects: [{ object: stolen }] })
  j.access.readable.add(stolen.digest)
  assert.throws(() => j.run({ append: [...j.append, a, { ...read, observationDigest: stolen.digest }] }), /Reused/)
  const saved = j.run({ append: [a, read] })
  assert.equal(saved.result.lookups.arms.push.injected, 1)
  assert.equal(saved.result.counts.injected, 0)
  for (const digest of [read.planDigest, read.observationDigest, extra.digest]) {
    j.access.readable.delete(digest)
    assert.throws(() => j.run(), /unavailable/)
    j.access.readable.add(digest)
  }
})

function pairedFixture(t, sizes, options = {}) {
  const store = new LocalEvidenceStore(':memory:')
  t.after(() => store.close())
  const uuid = n => 'ab012345-0000-4000-8000-' + String(n).padStart(12, '0')
  const environmentDigest = hash('host-model-environment')
  const retrievalDigest = hash('fixed-retriever')
  const access = {
    scopeDigest: design.scopeDigest, receiverDigest: design.receiverDigest, readable: new Set([card.digest]),
    environmentDigest, retrievalDigest, safety: 'clear',
  }
  const windows = []
  const bodies = []
  const pools = sizes.map((size, j) => ({
    poolDigest: hash('pool-' + j), sharedInputs: [hash('history-' + j)],
    tasks: Array.from({ length: size }, () => {
      const i = windows.length
      const task = createTaskCapsule({
        now: at(0), taxonomy: ['software-engineering'], abstractIntent: 'Verify status ' + i,
        riskClass: 'read_only', constraints: [], acceptanceTraits: [], omittedSensitiveFields: ['rawPrompt'],
      })
      bodies.push(task)
      access.readable.add(task.digest)
      const windowId = uuid(3 * i), pullId = uuid(3 * i + 1), pushId = uuid(3 * i + 2)
      const assignments = [pullId, pushId].map((opportunityId, arm) => {
        const offered = arm && !options.silent?.includes(i)
        const reason = !arm ? 'control' : offered ? 'recommended' : 'no_match'
        return {
          ...assignment(0, reason), opportunityId, capsuleDigest: task.digest, candidates: offered ? [ref] : [],
          subscription: { trigger: 'task_start', status: reason, settingsDigest: hash('fixed-settings'),
            sourceGroups: offered ? [[hash('frozen-revision')]] : [] },
        }
      })
      windows.push({ windowId, assignments })
      return { windowId, pullId, pushId, taskDigest: hash('task-' + i), capsuleDigest: task.digest }
    }),
  }))
  const plan = {
    design, ...ref, environmentDigest, retrievalDigest, startsAt: at(0), expiresAt: at(60),
    minimumNet: 0.01, armCostCap: 0.25, familySize: 1, familyAlpha: 0.05, pools, ...options.plan,
  }
  const request = { plan, registeredDigest: pairedRouteDigest(plan), windows, asOf: at(5) }
  function seal(i, grades, second = 5, extra = {}) {
    const row = windows[i]
    const append = []
    for (const [arm, allocation] of row.assignments.entries()) {
      const base = { decisionDigest: recommendationDecisionDigest(design, allocation), receivedAt: at(second) }
      if (second === 5) {
        if (allocation.selected && !extra.unknownDelivery) {
          const draft = createContextPlan(bodies[i], [card], {
            estimatedMaxTokens: 1024, purpose: 'verify', policyDigest: design.policyDigest,
          })
          const bound = bindRecommendationPlan(design, allocation, draft)
          store.putBatch({ objects: [{ object: bound }] })
          access.readable.add(bound.digest)
          append.push({ ...base, kind: 'delivered', objectDigest: bound.digest })
        }
        if (!extra.openLookup) append.push({ ...base, kind: 'lookup_close', requests: 0 })
      }
      if (grades[arm]) {
        const [passed, cost] = grades[arm]
        append.push({ ...base, kind: 'grade', passed, cost })
      }
    }
    auditStoredRecommendation(store, { design, ...row, asOf: at(second), append }, access)
  }
  const assess = (change = {}, grant = {}) => assessPairedRoute(store, { ...request, ...change }, { ...access, ...grant })
  return { request, plan, windows, access, assess, seal }
}
const win = [[false, 0], [true, 0]]
const loss = [[true, 0], [false, 0]]

test('paired net utility weights independent pools, retains silence and never counts replay as new evidence', t => {
  const f = pairedFixture(t, [1, 3], { silent: [2] })
  f.seal(0, [[false, 0.125], [true, 0.25]])
  f.seal(1, loss)
  f.seal(2, [[true, 0], [true, 0]])
  f.seal(3, loss)
  const first = f.assess()
  assert.equal(first.pools, 2)
  assert.equal(first.counts.pairs, 4)
  assert.equal(first.counts.corrected, 1)
  assert.equal(first.counts.regressed, 2)
  assert.equal(first.counts.silent, 1)
  assert.equal(first.counts.delivered, 3)
  assert.deepEqual(first.gross, { lower: 0, upper: 0 })
  assert.deepEqual(first.incrementalCost, { lower: 0.0625, upper: 0.0625 })
  assert.deepEqual(first.observedNet, { lower: -0.0625, upper: -0.0625 })
  assert.equal(first.advice, 'hold')
  assert.deepEqual(f.assess(), first)
  assert.deepEqual(f.assess({ windows: f.windows.slice(0, 1) }).observedNet, { lower: 0.875, upper: 0.875 })
  assert.throws(() => f.assess({ windows: f.windows.slice(0, 2) }), /whole pools/)
  assert.throws(() => f.assess({ windows: f.windows.slice(1) }), /ordered prefix/)
  assert.throws(() => f.assess({ asOf: at(6) }), /checkpoint unavailable/)
})

test('a missing grade and price widen the bound until their own sealed checkpoint, without overwriting history', t => {
  const f = pairedFixture(t, [1])
  f.seal(0, [[true, 0.125]])
  const early = f.assess()
  assert.deepEqual(early.gross, { lower: -1.5, upper: 0 })
  assert.deepEqual(early.observedNet, { lower: -1.625, upper: 0.125 })
  assert.equal(early.counts.missingCosts, 1)
  assert.equal(early.counts.missingLabels, 1)
  assert.equal(early.advice, 'hold')
  f.seal(0, [null, [true, 0.25]], 7)
  const later = f.assess({ asOf: at(7) })
  assert.deepEqual(later.observedNet, { lower: -0.125, upper: -0.125 })
  assert.notEqual(later.evidenceDigest, early.evidenceDigest)
  assert.deepEqual(f.assess(), early)
  assert.ok(later.confidence.lower >= early.confidence.lower && later.confidence.upper <= early.confidence.upper)
  f.seal(0, [], 60)
  assert.equal(f.assess({ asOf: at(60) }).advice, 'revalidate')
})

test('a paired commitment rejects linked pools, duplicate identities, changed routing and overspend', t => {
  const f = pairedFixture(t, [1, 1])
  for (const change of [
    (a, b) => { b.sharedInputs = a.sharedInputs },
    (a, b) => { b.tasks[0].capsuleDigest = a.tasks[0].capsuleDigest },
    (a, b) => { b.tasks[0].taskDigest = a.tasks[0].taskDigest },
    (a, b) => { b.tasks[0].pullId = a.tasks[0].pushId },
  ]) {
    const bad = structuredClone(f.plan)
    change(...bad.pools)
    assert.throws(() => pairedRouteDigest(bad), /dependent|Duplicate/)
  }
  assert.throws(() => f.assess({ plan: { ...f.plan, familySize: 3 } }), /commitment changed/)
  const wrong = structuredClone(f.windows)
  wrong[0].assignments[1].selected.claimId = 'changed'
  assert.throws(() => f.assess({ windows: wrong }), /intervention/)
  assert.throws(() => f.assess({}, { readable: new Set() }), /unavailable/)
  f.seal(0, [[false, 0.251], [true, 0]])
  assert.throws(() => f.assess(), /cap exceeded/)
})

test('confidence bounds distinguish independent pools from a single shared history and respect family size', t => {
  const evaluate = (sizes, grades, familySize = 1, options = {}) => {
    const f = pairedFixture(t, sizes, { plan: { familySize } })
    f.windows.forEach((_, i) => f.seal(i, grades, 5, options))
    return f
  }
  const many = Array(24).fill(1)
  const positive = evaluate(many, win)
  const full = positive.assess()
  assert.equal(full.advice, 'prioritize_retest')
  assert.ok(full.confidence.lower > positive.plan.minimumNet)
  assert.equal(positive.assess({ windows: positive.windows.slice(0, -1) }).advice, 'hold')
  assert.equal(positive.assess({}, { environmentDigest: hash('drift') }).advice, 'revalidate')
  assert.equal(positive.assess({}, { retrievalDigest: hash('drift') }).advice, 'revalidate')
  assert.equal(positive.assess({}, { safety: 'suspended' }).advice, 'pause')
  assert.equal(positive.assess({}, { safety: 'unknown' }).advice, 'hold')
  const grouped = evaluate([24], win).assess()
  assert.equal(grouped.advice, 'hold')
  assert.ok(grouped.confidence.lower < 0)
  assert.ok(evaluate(many, win, 8).assess().confidence.lower < full.confidence.lower)
  assert.equal(evaluate(many, loss).assess().advice, 'pause')
  assert.equal(evaluate(many, win, 1, { openLookup: true }).assess().advice, 'hold')
  assert.equal(evaluate(many, win, 1, { unknownDelivery: true }).assess().advice, 'hold')
})

test('all 4096 binary paths match exact first-crossing counts for repeated looks through 12 pools', t => {
  // For binary endpoints the product depends only on the number of wins
  // and losses. Cache the 90 possible prefix states from real checkpoints.
  const intervals = Array.from({ length: 13 }, () => [])
  for (let k = 0; k <= 12; k++) {
    const f = pairedFixture(t, Array(12).fill(1), { plan: { armCostCap: 0 } })
    f.windows.forEach((_, i) => f.seal(i, i < k ? win : loss))
    for (let n = Math.max(1, k); n <= 12; n++)
      intervals[n][k] = f.assess({ windows: f.windows.slice(0, n) }).confidence
  }
  // Integer weights out of 10^12. Reference totals use the rational
  // product criterion sum_f (1-f+f/p)^k (1-f)^(n-k) > 6 * 40, both tails.
  for (const [digit, expected] of [[1, 3224477431], [2, 4377088000], [5, 1953125000], [8, 4377088000], [9, 3224477431]]) {
    const mu = -1.5 + 2.5 * digit / 10
    let excluded = 0
    for (let path = 0; path < 4096; path++) {
      let k = 0, crossed = false
      for (let n = 1; n <= 12; n++) {
        k += (path >> (n - 1)) & 1
        const { lower, upper } = intervals[n][k]
        if (lower > mu || upper < mu) crossed = true
      }
      if (crossed) excluded += digit ** k * (10 - digit) ** (12 - k)
    }
    assert.equal(excluded, expected)
    assert.ok(excluded <= 0.05 * 10 ** 12)
  }
})
