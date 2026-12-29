import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import canonicalize from 'canonicalize'
import {
  auditRecommendationLifecycle, auditRecommendationWindow, bindRecommendationPlan, createContextPlan,
  createFeedbackEvent, createTaskCapsule, injectContextPlan, recommendationDecisionDigest, withMeasurement,
} from '../dist/client.js'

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
