import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { build } from 'esbuild'

// Exercise the internal runner and protocol from this checkout without a second workspace.
const dir = mkdtempSync(join(tmpdir(), 'aen-evidence-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const bundle = join(dir, 'fixture.cjs')
await build({
  define: { 'import.meta.url': JSON.stringify(import.meta.url) },
  stdin: { contents: `
    export { LocalEvidenceStore } from '@aen/local-store'
    export { absTemplate, runEvaluationMatrix, aggregateExperiment } from '@aen/evaluation'
    export { finalizeProtocolObject, toObjectRef, assertClaimSupport, TREATMENT_STRATEGY_KEY } from '@aen/protocol'
  `, resolveDir: process.cwd() },
  tsconfig: 'tsconfig.json', platform: 'node', target: 'node22', format: 'cjs', bundle: true, outfile: bundle,
})
const { LocalEvidenceStore, absTemplate, runEvaluationMatrix, aggregateExperiment,
  finalizeProtocolObject: finalize, toObjectRef: ref, assertClaimSupport, TREATMENT_STRATEGY_KEY } = createRequire(import.meta.url)(bundle)

const time = '2026-08-20T00:00:00Z'
const fixture = JSON.parse(readFileSync('test/fixtures/aexp-20260820/experience_revision.json', 'utf8'))
const environment = { capturedAt: time, disclosure: 'metadata' }
const manifest = finalize({
  protocolVersion: '0.1', objectType: 'harness_manifest', manifestId: 'fixture', capturedAt: time,
  configurationDigest: 'sha256:' + '1'.repeat(64), adapter: { name: 'test', version: '1' },
  harness: { name: 'test', version: '1' }, sessionScope: {}, modelSurface: {}, artifacts: [], policies: {}, environment,
  coverage: { mode: 'trace_only', models: 'none', tools: 'none', skills: 'none',
    policies: 'none', preset: 'none', effectiveSurface: 'none', limitations: [] },
})
const { digest, ...original } = fixture
const prior = finalize({
  ...original,
  recipe: {
    strategy: 'Verify state before retrying',
    preconditions: [{ checkId: 'read', description: 'Read access', required: true }],
    steps: [{ stepId: 'check', instruction: 'Read current state', riskClass: 'read_only', evidenceRefs: original.evidenceRefs }],
    checkpoints: [], fallbacks: [{ when: 'Unavailable', action: 'Ask for confirmation', riskClass: 'read_only' }],
    stopConditions: ['Already committed'],
  },
})
const experienceRef = { experienceId: prior.experienceId, revision: prior.revision, digest: prior.digest }

function experiment(t, randomization = 'interleaved_cells') {
  const store = new LocalEvidenceStore(join(mkdtempSync(join(dir, 'case-')), 'local.sqlite'))
  t.after(() => store.close())
  // This synthetic driver simulates recorded-run metadata only to exercise the H3 validator.
  const { task, graders } = absTemplate('T01')
  const { digest, extensions, ...template } = task
  const benchmark = finalize({ ...template, task: { ...task.task, taxonomy: ['x'] },
    trialPlan: { ...task.trialPlan, repetitions: 3, randomization },
    validity: { status: 'validated', issueClarityReviewed: true, acceptanceAlignmentReviewed: true,
      solvabilityReviewed: true, reviewerRefs: [prior.publisher], reviewedAt: time, contaminationRisk: 'low' },
  })
  store.putBatch({ objects: [manifest, prior, ...graders, benchmark].map(object => ({ object })) })
  const config = {
    model: { modelId: 'fixture', provider: 'fixture', observedAt: time, mutability: 'immutable' },
    harnessConfigurationDigest: manifest.configurationDigest, harnessManifestDigest: manifest.digest,
  }
  const plan = {
    experimentId: 'test', benchmarkSelectors: [benchmark.digest], repetitions: 3, reliabilityK: 1,
    minValidTrialsPerCell: 1, excludedStatuses: [], confidenceLevel: 0.95,
    cells: [{ ...config, cellId: 'B', treatment: 'baseline' },
      { ...config, cellId: 'T', treatment: 'experience_applied', experienceRef }],
    comparisons: [{ comparisonId: 'test', comparisonKind: 'experience_uplift', baselineCellId: 'B',
      treatmentCellId: 'T', primaryMetric: 'success_rate', confounders: [] }],
  }
  const calls = []
  const driver = {
    name: 'fixture', executionMode: 'recorded_run',
    async run({ cell, trialIndex, attemptIndex, experimentId }) {
      calls.push(cell.cellId + trialIndex)
      const passed = cell.treatment === 'experience_applied'
      const acceptanceResults = task.task.acceptance.map(c => ({ criterionId: c.id, passed, evidenceRefs: [] }))
      const observation = finalize({
        protocolVersion: '0.1', objectType: 'observation', observationId: calls.at(-1),
        ...(passed && { experienceRef }), configurationCell: { ...config, environment },
        experiment: { experimentId, cellId: cell.cellId, trialIndex, attemptIndex, randomization },
        taskRef: benchmark.benchmarkId, evaluatorRef: graders[0].graderId, treatment: cell.treatment,
        outcome: passed ? 'success' : 'failure', acceptanceResults, metrics: {}, evidenceRefs: [],
        independence: { evaluatorActor: prior.publisher }, createdAt: time,
        extensions: { 'https://aen.dev/extensions/aen/evaluation-execution-mode': 'recorded_run' },
      })
      return { observation, status: passed ? 'success' : 'agent_failure', graderResults: acceptanceResults }
    },
  }
  return { store, benchmark, calls, plan, run: () => runEvaluationMatrix(store, plan, driver) }
}

test('interleaved_cells alternates driver calls and none retains cell order', async t => {
  const interleaved = experiment(t)
  await interleaved.run()
  assert.deepEqual(interleaved.calls, ['B0', 'T0', 'B1', 'T1', 'B2', 'T2'])
  const sequential = experiment(t, 'none')
  await sequential.run()
  assert.deepEqual(sequential.calls, ['B0', 'B1', 'B2', 'T0', 'T1', 'T2'])
})

test('inconsistent or unsupported schedules fail before driver execution', async t => {
  const short = experiment(t)
  short.plan.repetitions = 1
  await assert.rejects(short.run(), /repetitions.*disagree/)
  assert.deepEqual(short.calls, [])
  for (const mode of ['random_order', 'blocked']) {
    const unsupported = experiment(t, mode)
    await assert.rejects(unsupported.run(), /Unsupported trial randomization/)
    assert.deepEqual(unsupported.calls, [])
  }
})

test('selecting a subset of trials cannot produce an eligible comparison', async t => {
  const { store, plan, run } = experiment(t)
  const { trials } = await run()
  const partial = aggregateExperiment(store, { ...plan, trialSelectors: trials.slice(0, 2).map(x => x.digest) })
  assert.equal(partial.comparisons[0].counterfactualEligibility.status, 'ineligible')
  assert.ok(partial.comparisons[0].counterfactualEligibility.reasonCodes.includes('BENCHMARK_REPETITIONS_MISMATCH'))
})

test('H3 evidence follows the evaluated recipe, even in a contribution without its predecessor body', async t => {
  const { run, benchmark } = experiment(t)
  const { aggregate, observations, trials } = await run()
  const graph = [benchmark, aggregate, ...observations, ...trials]
  const observation = ref(observations.find(o => o.experienceRef))
  const next = { ...prior, revision: 2, supersedes: experienceRef,
    claims: [{ ...prior.claims[0], mode: 'causal', evidenceLevel: 'H3', supportingEvidenceRefs: [observation] }],
    relations: [{ type: 'evaluated_on', target: ref(aggregate) }], evidenceRefs: [observation],
    recipe: structuredClone(prior.recipe) }
  delete next.digest
  next.recipe.steps[0].evidenceRefs = [observation]
  assert.doesNotThrow(() => assertClaimSupport(finalize(next), graph))
  for (const edit of [
    r => { r.strategy = 'Use a different strategy' },
    r => { r.steps[0].instruction = 'Retry immediately' },
    r => { r.preconditions[0].required = false },
    r => { r.checkpoints.push({ checkId: 'extra', description: 'Inspect', required: true }) },
    r => { r.fallbacks[0].action = 'Retry' },
    r => { r.stopConditions = [] },
    r => { r.steps[0].riskClass = 'external_write' },
  ]) {
    const changed = structuredClone(next)
    edit(changed.recipe)
    assert.throws(() => assertClaimSupport(finalize(changed), graph), /H3 claim missing/)
  }
  // A legacy trial without a strategy marker can only be verified with the predecessor itself.
  const replacements = new Map(trials.map(({ digest, ...trial }) => {
    const copy = structuredClone(trial)
    delete copy.extensions[TREATMENT_STRATEGY_KEY]
    return [digest, finalize(copy)]
  }))
  const { digest: oldDigest, ...draft } = structuredClone(aggregate)
  const replace = x => ref(replacements.get(x.digest))
  draft.trialRefs = draft.trialRefs.map(replace)
  for (const cell of draft.cellSummaries) cell.trialRefs = cell.trialRefs.map(replace)
  const legacyAggregate = finalize(draft)
  const legacy = [benchmark, legacyAggregate, ...observations, ...replacements.values()]
  next.relations[0].target = ref(legacyAggregate)
  assert.throws(() => assertClaimSupport(finalize(next), legacy), /H3 claim missing/)
  assert.doesNotThrow(() => assertClaimSupport(finalize(next), [...legacy, prior]))
  next.recipe.stopConditions = []
  assert.throws(() => assertClaimSupport(finalize(next), [...legacy, prior]), /H3 claim missing/)
})
