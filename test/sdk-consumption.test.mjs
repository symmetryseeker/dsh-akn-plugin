import test from 'node:test'
import assert from 'node:assert/strict'
import { createContextPlan, createTaskCapsule, injectContextPlan, ContextBudgetExceededError } from '../dist/client.js'

const capsule = createTaskCapsule({
  taxonomy: ['software-engineering'], abstractIntent: 'Check status', riskClass: 'read_only',
  constraints: [], acceptanceTraits: [], omittedSensitiveFields: ['rawPrompt'],
})
function card(id, overrides = {}) {
  return {
    experienceId: 'urn:example:' + id, revision: 1, digest: 'sha256:' + id.repeat(64),
    title: 'Timeout', summary: 'Read the status.', intendedUseSummary: ['Timeout'],
    outOfScopeSummary: [], knownFailureSummary: [], safetyLabels: [], sourceSummary: 'fixture',
    taskFamilies: ['software-engineering'], scoreExplanation: ['Matched'],
    compatibility: 'compatible', maxEvidenceLevel: 'H2',
    availableSections: ['card'], estimatedSectionTokens: { card: 50 }, ...overrides,
  }
}
function plan(cards, options = {}) {
  return createContextPlan(capsule, cards, { estimatedMaxTokens: 1024, ...options })
}
function host(plan, sections, receipt = { injectedSections: ['card'] }) {
  const reads = [], delivered = [], recorded = []
  const input = {
    plan,
    source: { async read(ref, names) {
      reads.push(names)
      return { experienceRef: ref, sections }
    } },
    async inject(payload) {
      delivered.push(payload)
      return receipt
    },
    record(observation) { recorded.push(observation) },
  }
  return { input, reads, delivered, recorded }
}

test('merging a retry does not spend two slots on one revision or conceal a veto', async () => {
  const failed = card('a'), kept = card('b'), next = card('c')
  const original = [failed, kept], retry = [{ ...kept }, next]
  const checksByDigest = { [failed.digest]: { localChecks: 'failed' } }
  const combined = plan([...original, ...retry], { checksByDigest, maxExperiences: 2 })
  assert.deepEqual(combined.selections.map(s => s.experienceRef.digest), [kept.digest, next.digest])
  const { input, reads } = host(combined, { card:'status' }, { byDigest: {
    [next.digest]: { injectedSections:['card'] },
  } })
  const observations = await injectContextPlan(input)
  assert.equal(reads.length, 2)
  assert.deepEqual(observations.map(o => o.injectedSections), [[], ['card']])
  const vetoed = { ...kept, safetyLabels:['local-rollback-or-harm'] }
  for (const stale of [[kept, vetoed], [vetoed, kept]]) {
    const updated = plan([...stale, next], { maxExperiences: 1 })
    assert.equal(updated.selections[0].experienceRef.digest, next.digest)
  }
})

test('a byte ceiling drops optional sections before reading and still checks exact UTF-8 size', async () => {
  const main = card('a', {
    availableSections: ['card', 'recipe'], estimatedSectionTokens: { card: 8, recipe: 50 },
  })
  const compact = plan([main], { maxBytes: 32 })
  const { input, reads } = host(compact, { card: '核对结果' })
  await injectContextPlan(input)
  assert.deepEqual(reads, [['card']])
  assert.notEqual(compact.policyDigest, plan([main]).policyDigest)
  assert.equal(plan([main], { maxBytes: 8 }).selections.length, 0)
  assert.throws(() => plan([main], { maxBytes: 0 }), /maxBytes/)
  // A 32-byte body fits the eight-token estimate, but exceeds 29 exact bytes.
  const tooBig = host(plan([main], { maxBytes: 29 }), { card:'核对结果后处理' })
  await assert.rejects(injectContextPlan(tooBig.input), ContextBudgetExceededError)
  assert.equal(tooBig.delivered.length, 0)
  assert.equal(tooBig.recorded.length, 0)
})

test('the read adapter cannot enlarge the plan or smuggle extra sections into delivery', async () => {
  const revision = card('a')
  const original = plan([revision])
  const { input, delivered, recorded } = host(original, {})
  input.source.read = async (experienceRef, names) => {
    names.push('evidence')
    return { experienceRef, sections: { card:'status', evidence:'not requested' } }
  }
  await assert.rejects(injectContextPlan(input), /unplanned sections/)
  assert.deepEqual(original.selections[0].sections, ['card'])
  input.source.read = async experienceRef => {
    experienceRef.revision++
    return { experienceRef, sections:{ card:'replacement' } }
  }
  await assert.rejects(injectContextPlan(input), /different immutable/)
  assert.equal(original.selections[0].experienceRef.revision, revision.revision)
  assert.equal(delivered.length, 0)
  assert.equal(recorded.length, 0)
})

test('a new local veto between planning and reading cancels verification and adoption', async () => {
  const selected = card('b')
  const checksByDigest = { [selected.digest]: { localChecks:'passed' } }
  for (const purpose of ['verify', 'adopt']) {
    for (const warning of ['local-rollback-or-harm', 'local-retest-required']) {
      const fixture = host(plan([selected], { purpose, checksByDigest }), { card: { safetyLabels:[warning] } })
      await assert.rejects(injectContextPlan(fixture.input), /requires review/)
      assert.equal(fixture.delivered.length, 0)
      assert.equal(fixture.recorded.length, 0)
    }
  }
})

test('required negative cases cannot silently disappear at selection or delivery', async () => {
  const bad = card('a', { negativeCaseSummary:'Status unknown' })
  const complete = card('b', {
    negativeCaseSummary:'Status unknown', availableSections:['card', 'cases'],
    estimatedSectionTokens:{ card:50, cases:50 },
  })
  const { negativeCaseSummary, ...partialProjection } = complete
  for (const conflict of [[complete, partialProjection], [partialProjection, complete]]) {
    assert.deepEqual(plan(conflict).selections, [])
  }
  const selected = plan([bad, complete], { maxExperiences:1 })
  assert.equal(selected.selections[0].experienceRef.digest, complete.digest)
  const sections = { card:'status', cases:[{ negative:{ outcomeSummary:'Status unknown' } }] }
  const missing = host(selected, { ...sections, cases:[] })
  await assert.rejects(injectContextPlan(missing.input), /required negative case/)
  assert.equal(missing.delivered.length, 0)
  const partial = host(selected, sections)
  await assert.rejects(injectContextPlan(partial.input), /required negative cases/)
  assert.equal(partial.recorded.length, 0)
  const skipped = host(selected, sections, { injectedSections:[] })
  assert.deepEqual((await injectContextPlan(skipped.input))[0].injectedSections, [])
  const full = host(selected, sections, { injectedSections:['card', 'cases'] })
  assert.deepEqual((await injectContextPlan(full.input))[0].injectedSections, ['card', 'cases'])
})

test('independent deliveries have unique receipts even in one millisecond, fixed replay stays repeatable', async t => {
  const now = '2026-08-01T00:00:00.000Z'
  t.mock.timers.enable({ apis:['Date'], now:Date.parse(now) })
  const { input } = host(plan([card('c')]), { card:'status' })
  const [first] = await injectContextPlan(input)
  const [second] = await injectContextPlan(input)
  assert.equal(first.createdAt, second.createdAt)
  assert.notEqual(first.injectionId, second.injectionId)
  assert.notEqual(first.digest, second.digest)
  assert.deepEqual(await injectContextPlan({ ...input, now }), await injectContextPlan({ ...input, now }))
})
