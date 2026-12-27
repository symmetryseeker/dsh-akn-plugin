import test from 'node:test'
import assert from 'node:assert/strict'
import { createContextPlan, createTaskCapsule } from '../dist/client.js'

const capsule = createTaskCapsule({
  taxonomy: ['software-engineering'], abstractIntent: 'Check request status after a timeout',
  constraints: [], acceptanceTraits: [], riskClass: 'read_only', omittedSensitiveFields: ['rawPrompt'],
})

function card(id, overrides = {}) {
  return {
    experienceId: 'urn:aen:example:' + id, revision: 1, digest: 'sha256:' + id.repeat(64),
    title: 'Timeout', summary: 'Read the status.', intendedUseSummary: ['Timeout'],
    outOfScopeSummary: [], knownFailureSummary: [], safetyLabels: [], sourceSummary: 'fixture',
    taskFamilies: ['software-engineering'], scoreExplanation: ['Matched'],
    compatibility: 'compatible', maxEvidenceLevel: 'H0',
    availableSections: ['card'], estimatedSectionTokens: { card: 10 }, ...overrides,
  }
}

function plan(cards, options = {}) {
  return createContextPlan(capsule, cards, { estimatedMaxTokens: 100, ...options })
}

function selected(cards, options) {
  return plan(cards, options).selections.map(s => s.experienceRef.digest)
}

test('a single slot keeps the top retrieved card even when its digest sorts last', () => {
  const first = card('f')
  const second = card('0')
  const options = { maxExperiences: 1 }
  assert.deepEqual(selected([first, second], options), [first.digest])
  assert.deepEqual(selected([second, first], options), [second.digest])
})

test('two slots and a tight token budget both preserve upstream order on ties', () => {
  const cards = Object.freeze([card('f'), card('a'), card('0')])
  const expected = cards.slice(0, 2).map(c => c.digest)
  for (const ordering of ['compatibility_first', 'evidence_first', 'custom', 'cost_first']) {
    assert.deepEqual(selected(cards, { ordering, maxExperiences: 2 }), expected)
    assert.deepEqual(selected(cards, { ordering, estimatedMaxTokens: 20 }), expected)
    assert.deepEqual(selected(cards, { ordering, estimatedMaxTokens: 19 }), expected.slice(0, 1))
  }
})

test('eligibility and explicit priority still outrank retrieval position', () => {
  const exact = card('a', { compatibility: 'exact' })
  const stronger = card('b', { maxEvidenceLevel: 'H2' })
  const strongestExact = card('c', { compatibility: 'exact', maxEvidenceLevel: 'H1' })
  const cards = [
    card('1', { compatibility: 'unknown', maxEvidenceLevel: 'H3' }),
    card('2', { compatibility: 'incompatible', maxEvidenceLevel: 'H3' }),
    card('3', { compatibility: 'exact', maxEvidenceLevel: 'H3', contestedClaimIds: ['disputed'] }),
    stronger, exact, strongestExact,
  ]
  assert.deepEqual(selected(cards), [strongestExact.digest, exact.digest, stronger.digest])
  assert.deepEqual(selected(cards, { ordering: 'evidence_first' }),
    [stronger.digest, strongestExact.digest, exact.digest])
})

test('required negative cases stay with their card or the entire card is skipped', () => {
  const first = card('f', {
    availableSections: ['card', 'recipe', 'cases'], negativeCaseSummary: 'Status unknown',
    estimatedSectionTokens: { card: 10, cases: 5, recipe: 3 },
  })
  const fallback = card('0')
  const cards = [first, fallback]
  const [picked] = plan(cards, { estimatedMaxTokens: 15 }).selections
  assert.equal(picked.experienceRef.digest, first.digest)
  assert.equal(picked.requiredNegativeCase, true)
  assert.deepEqual(picked.sections, ['card', 'cases'])
  assert.equal(picked.maxEstimatedTokens, 15)
  assert.deepEqual(selected(cards, { estimatedMaxTokens: 14 }), [fallback.digest])
  assert.deepEqual(selected(cards, { estimatedMaxTokens: 9 }), [])
})

test('host checks govern both verification and adoption before assigning a scarce slot', () => {
  const failed = card('f', { maxEvidenceLevel: 'H4', compatibility: 'exact' })
  const pending = card('a')
  const confirmed = card('b', { maxEvidenceLevel: 'H2' })
  const checksByDigest = {
    [failed.digest]: { localChecks: 'failed' },
    [pending.digest]: { localChecks: 'passed' },
    [confirmed.digest]: { localChecks: 'passed' },
  }
  const inspect = plan([failed, pending], { maxExperiences: 1, checksByDigest })
  assert.equal(inspect.selections[0].experienceRef.digest, pending.digest)
  assert.ok(inspect.selections[0].reasonCodes.includes('VERIFICATION_ONLY'))
  assert.deepEqual(selected([failed, pending], { purpose: 'adopt', checksByDigest }), [])
  assert.deepEqual(selected([confirmed], { purpose: 'adopt' }), [])
  const action = plan([failed, pending, confirmed], { purpose: 'adopt', maxExperiences: 1, checksByDigest })
  assert.equal(action.selections.length, 1)
  assert.equal(action.selections[0].experienceRef.digest, confirmed.digest)
  assert.ok(action.selections[0].reasonCodes.includes('LOCAL_CHECKS_PASSED'))
  assert.notEqual(action.policyDigest, inspect.policyDigest)
  for (const checks of [{ adverse:true }, { needsAdaptation:true }, { localChecks:'unknown' }]) {
    assert.deepEqual(selected([confirmed], { purpose:'adopt', checksByDigest:{
      [confirmed.digest]: { localChecks:'passed', ...checks },
    } }), [])
  }
  assert.throws(() => plan([pending], { purpose:'execute' }))
  assert.throws(() => plan([pending], { checksByDigest:{ [pending.digest]: {
    localChecks:'passed', failedTraits:['status'],
  } } }))
})
