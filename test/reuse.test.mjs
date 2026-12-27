import test from 'node:test'
import assert from 'node:assert/strict'
import { createFeedbackEvent, decideReuse, summarizeReuseOutcomes } from '../dist/client.js'

const card = {
  experienceId: 'urn:aen:recipe:status', digest: 'sha256:' + 'b'.repeat(64), revision: 1,
  title: 'Check order state', summary: 'Read status before retrying.',
  intendedUseSummary: ['Timeout'], outOfScopeSummary: ['Missing permissions'], knownFailureSummary: [],
  taskFamilies: ['software-engineering'], compatibility: 'compatible', maxEvidenceLevel: 'H2',
  safetyLabels: [], sourceSummary: 'fixture', availableSections: ['card', 'recipe'], scoreExplanation: ['Matched'],
}
const passed = { localChecks: 'passed' }

test('adoption advice requires local checks and cannot stand in for injection evidence', () => {
  assert.equal(decideReuse(undefined, passed).decision, 'abstain')
  assert.equal(decideReuse(card).decision, 'verify')
  assert.equal(decideReuse(card, { localChecks: 'unknown' }).decision, 'verify')
  assert.equal(decideReuse(card, { ...passed, needsAdaptation: true }).decision, 'adapt')
  assert.equal(decideReuse(card, passed).decision, 'adopt')
  assert.throws(() => createFeedbackEvent({ experienceRef: card, decision: 'adopted' }), /requires a ContextInjectionObservation/)
  for (const maxEvidenceLevel of ['H0', 'H1']) {
    assert.equal(decideReuse({ ...card, maxEvidenceLevel }, passed).decision, 'verify')
  }
  const metricSummary = { sampleSize: 10, method: 'paired', negativeTransferRate: 0.1 }
  assert.equal(decideReuse({ ...card, metricSummary }, passed).decision, 'verify')
})

test('conflicts, harm and uncertainty override positive checks and high evidence', () => {
  const strong = { ...card, maxEvidenceLevel: 'H3', compatibility: 'exact' }
  for (const [override, checks, decision, reason] of [
    [{ compatibility: 'incompatible' }, passed, 'reject', 'INCOMPATIBLE'],
    [{ compatibility: 'unknown' }, passed, 'abstain', 'UNKNOWN_COMPATIBILITY'],
    [{ contestedClaimIds: ['c1'] }, passed, 'reject', 'CONTESTED_CLAIM'],
    [{ safetyLabels: ['local-rollback-or-harm'], compatibility: 'unknown' }, passed, 'reject', 'ADVERSE_FEEDBACK'],
    [{ safetyLabels: ['local-retest-required'] }, passed, 'abstain', 'LOCAL_RETEST_REQUIRED'],
    [{ safetyLabels: ['unverified'] }, passed, 'verify', 'INSUFFICIENT_EVIDENCE'],
    [{}, { ...passed, adverse: true }, 'reject', 'ADVERSE_FEEDBACK'],
    [{}, { localChecks: 'failed', needsAdaptation: true }, 'reject', 'LOCAL_CHECKS_FAILED'],
  ]) {
    const result = decideReuse({ ...strong, ...override }, checks)
    assert.equal(result.decision, decision)
    assert.ok(result.reasonCodes.includes(reason))
  }
  assert.throws(() => decideReuse({ ...card, compatibility: 'maybe' }, passed), /Invalid ExperienceCard/)
  assert.throws(() => decideReuse(card, { localChecks: true }))
  assert.throws(() => decideReuse(card, { ...passed, advers: true }))
})

test('acceptance pairs, costs and rollbacks have independent reporting coverage', () => {
  const report = summarizeReuseOutcomes([
    { runId: 'a', before: false, after: true, extraCost: 0, rolledBack: false },
    { runId: 'b', before: true, after: false, extraCost: 0.25, rolledBack: false },
    { runId: 'c', before: true, after: true, extraCost: null },
    { runId: 'd', before: false, after: false, rolledBack: null },
    { runId: 'e', before: null, after: true, extraCost: 0.5, rolledBack: true },
    { runId: 'f', before: true },
    { runId: 'g' },
  ])
  assert.deepEqual(report, {
    total: 7, paired: 4, unobserved: 3, corrected: 1, regressed: 1, unchangedPass: 1, unchangedFail: 1,
    rollbacks: 1, missingRollback: 4, observedCost: 0.75, missingCost: 4,
  })
  assert.equal(summarizeReuseOutcomes([]).total, 0)
})

test('invalid outcome reports and repeated runs cannot inflate the totals', () => {
  assert.throws(() => summarizeReuseOutcomes([{}]))
  for (const row of [{ runId: ' ' }, { before: 1 }, { after: 'passed' }, { rolledBack: 'no' },
    { extraCost: -1 }, { extraCost: Infinity }, { extraCost: NaN }, { decision: 'adopt' }]) {
    assert.throws(() => summarizeReuseOutcomes([{ runId: 'r', ...row }]))
  }
  assert.throws(() => summarizeReuseOutcomes([{ runId: 'a' }, { runId: 'a' }]), /Duplicate/)
  assert.throws(() => summarizeReuseOutcomes(['a', 'b'].map(runId => ({ runId, extraCost: Number.MAX_VALUE }))), /overflow/)
})
