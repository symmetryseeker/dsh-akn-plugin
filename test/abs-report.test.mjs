import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { build } from 'esbuild'

const dir = mkdtempSync(join(tmpdir(), 'aen-abs-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const bundle = join(dir, 'evaluation.cjs')
await build({
  define: { 'import.meta.url': JSON.stringify(import.meta.url) },
  stdin: { contents: `
    export { LocalEvidenceStore } from '@aen/local-store'
    export { absTemplate, runEvaluationMatrix, comparisonEvidenceDecision } from '@aen/evaluation'
    export { finalizeProtocolObject, toObjectRef, assertClaimSupport } from '@aen/protocol'
  `, resolveDir: process.cwd() },
  tsconfig: 'tsconfig.json', platform: 'node', target: 'node22', format: 'cjs', bundle: true, outfile: bundle,
})
const { LocalEvidenceStore, absTemplate, runEvaluationMatrix, comparisonEvidenceDecision,
  finalizeProtocolObject: finalize, toObjectRef: ref, assertClaimSupport } = createRequire(import.meta.url)(bundle)
const time = '2026-08-20T00:00:00Z'
const experience = JSON.parse(readFileSync('test/fixtures/aexp-20260820/experience_revision.json', 'utf8'))
const environment = { capturedAt: time, disclosure: 'metadata' }
const manifest = finalize({
  protocolVersion: '0.1', objectType: 'harness_manifest', manifestId: 'fixture', capturedAt: time,
  configurationDigest: 'sha256:' + '1'.repeat(64), adapter: { name: 'test', version: '1' },
  harness: { name: 'test', version: '1' }, sessionScope: {}, modelSurface: {}, artifacts: [], policies: {}, environment,
  coverage: { mode: 'trace_only', models: 'none', tools: 'none', skills: 'none',
    policies: 'none', preset: 'none', effectiveSurface: 'none', limitations: [] },
})

// Simulate recorded-run metadata locally to exercise the actual comparison gates.
async function experiment({ base = [10, 11, 12], applied = [0, 1, 2], excluded = [],
  metric = 'cost_usd', declared = metric, otherEvaluator = false, otherSeed = false } = {}) {
  const store = new LocalEvidenceStore(':memory:')
  const { task: { digest, extensions, ...template }, graders } = absTemplate('T01')
  const benchmark = finalize({ ...template, task: { ...template.task, taxonomy: ['x'] },
    trialPlan: { ...template.trialPlan, repetitions: base.length, primaryMetric: declared },
    validity: { status: 'validated', issueClarityReviewed: true, acceptanceAlignmentReviewed: true,
      solvabilityReviewed: true, reviewerRefs: [experience.publisher], reviewedAt: time, contaminationRisk: 'low' },
  })
  const { experienceId, revision } = experience
  const experienceRef = { experienceId, revision, digest: experience.digest }
  const config = { model: { modelId: 'fixture', provider: 'fixture', observedAt: time, mutability: 'immutable' },
    harnessConfigurationDigest: manifest.configurationDigest, harnessManifestDigest: manifest.digest }
  const plan = {
    experimentId: 'pair', benchmarkSelectors: [benchmark.digest], repetitions: base.length, reliabilityK: 1,
    minValidTrialsPerCell: excluded.length ? 2 : base.length, excludedStatuses: ['infra_error'], confidenceLevel: 0.95,
    cells: [{ ...config, cellId: 'B', treatment: 'baseline' },
      { ...config, cellId: 'T', treatment: 'experience_applied', experienceRef }],
    comparisons: [{ comparisonId: 'pair', comparisonKind: 'experience_uplift', baselineCellId: 'B',
      treatmentCellId: 'T', primaryMetric: metric, confounders: [] }],
  }
  const driver = {
    name: 'fixture', executionMode: 'recorded_run',
    async run({ cell, trialIndex, attemptIndex, experimentId }) {
      const treatment = cell.cellId === 'T'
      const observationId = cell.cellId + trialIndex
      const skip = excluded.includes(observationId)
      const value = (treatment ? applied : base)[trialIndex]
      const field = { cost_usd: 'totalCostUsd', quality: 'qualityScore', latency_ms: 'latencyMs' }[metric]
      const acceptanceResults = benchmark.task.acceptance.map(c => ({ criterionId: c.id, passed: !skip, evidenceRefs: [] }))
      const observation = finalize({
        protocolVersion: '0.1', objectType: 'observation', observationId,
        ...(treatment && { experienceRef }), configurationCell: { ...config, environment },
        experiment: { experimentId, cellId: cell.cellId, trialIndex, attemptIndex,
          seedPolicy: otherSeed && treatment ? 'other' : benchmark.trialPlan.seedPolicy },
        taskRef: benchmark.benchmarkId, evaluatorRef: otherEvaluator && treatment ? 'other' : graders[0].graderId,
        treatment: cell.treatment, outcome: skip ? 'aborted' : 'success', acceptanceResults, evidenceRefs: [],
        metrics: value === undefined || skip ? {} : { [field]: value },
        independence: { evaluatorActor: experience.publisher }, createdAt: time,
        extensions: { 'https://aen.dev/extensions/aen/evaluation-execution-mode': 'recorded_run' },
      })
      return { observation, status: skip ? 'infra_error' : 'success', graderResults: acceptanceResults }
    },
  }
  try {
    store.putBatch({ objects: [manifest, experience, ...graders, benchmark].map(object => ({ object })) })
    return { benchmark, ...(await runEvaluationMatrix(store, plan, driver)) }
  } finally { store.close() }
}

async function report(options) {
  return (await experiment(options)).aggregate
}

function observational(aggregate, reason) {
  const decision = comparisonEvidenceDecision(aggregate, 'pair')
  assert.equal(decision.maximumEvidenceLevel, 'H2')
  assert.equal(decision.mode, 'observational')
  assert.equal(decision.conclusion, 'inconclusive')
  assert.ok(decision.reasonCodes.includes(reason), decision.reasonCodes.join(', '))
}

test('partial metric coverage is descriptive and cannot support causal improvement', async () => {
  for (const metric of ['cost_usd', 'quality', 'latency_ms']) {
    const partial = await report({ metric, applied: [1, 2, undefined] })
    observational(partial, 'PRIMARY_METRIC_INCOMPLETE')
    const [comparison] = partial.comparisons
    assert.equal(comparison.treatmentEstimate, 1.5)
    assert.match(comparison.uncertainty.method, /2\/3 treatment/)
    assert.equal(comparison.uncertainty.lower, undefined)
  }
  const missing = await report({ applied: [] })
  observational(missing, 'PRIMARY_METRIC_UNAVAILABLE')
  assert.equal(missing.cellSummaries[1].metricSummary.costUsd, undefined)
  assert.match(missing.cellSummaries[1].metricSummary.method, /cost 0\/3/)
  for (const [base, applied] of [[10, 1], [0.1, 0.05]]) {
    const flat = await report({ base: [base, base, base], applied: [applied, applied, applied] })
    observational(flat, 'PRIMARY_METRIC_UNCERTAINTY_UNAVAILABLE')
    assert.equal(flat.comparisons[0].uncertainty.lower, undefined)
  }
  const single = await report({ base: [10], applied: [1] })
  observational(single, 'PRIMARY_METRIC_UNCERTAINTY_UNAVAILABLE')
  single.comparisons[0].counterfactualEligibility = { status: 'eligible', reasonCodes: [] }
  observational(single, 'PRIMARY_METRIC_UNCERTAINTY_UNAVAILABLE')
})

test('registration drift and different surviving repetitions block H3, while matched trials still qualify', async () => {
  observational(await report({ declared: 'success_rate' }), 'PRIMARY_METRIC_DISAGREES_WITH_BENCHMARK')
  observational(await report({ otherEvaluator: true }), 'EVALUATOR_CHANGED_BETWEEN_ARMS')
  observational(await report({ otherSeed: true }), 'TRIAL_SCHEDULE_DISAGREES_WITH_BENCHMARK')
  const unpaired = await report({ excluded: ['B0', 'T1'] })
  observational(unpaired, 'UNPAIRED_VALID_TRIALS')
  assert.equal(unpaired.comparisons[0].uncertainty.upper, undefined)
  for (const excluded of [[], ['B2', 'T2']]) {
    const valid = await report({ excluded })
    assert.equal(comparisonEvidenceDecision(valid, 'pair').maximumEvidenceLevel, 'H3')
    assert.equal(valid.comparisons[0].conclusion, 'improved')
    assert.equal(valid.comparisons[0].absoluteDifference, -10)
  }
})

// A historical or imported aggregate may still say eligible. Recompute the
// claim from its graph, using valid digests even for a misleading summary.
function verifyClaim({ aggregate, benchmark, trials, observations }, edit = () => {}, observationId = 'T0') {
  const { digest, ...draft } = structuredClone(aggregate)
  edit(draft.comparisons[0], draft)
  const reported = finalize(draft)
  const observation = ref(observations.find(o => o.observationId === observationId))
  const { digest: prior, ...original } = experience
  const next = finalize({ ...original, revision: 2,
    supersedes: { experienceId: original.experienceId, revision: original.revision, digest: prior },
    claims: [{ ...original.claims[0], mode: 'causal', evidenceLevel: 'H3', supportingEvidenceRefs: [observation] }],
    relations: [{ type: 'evaluated_on', target: ref(reported) }], evidenceRefs: [observation],
  })
  assertClaimSupport(next, [benchmark, reported, ...observations, ...trials])
}

test('imported H3 claims require reproducible measurements, uncertainty and a non-excluded witness', async () => {
  const complete = await experiment()
  assert.doesNotThrow(() => verifyClaim(complete))
  assert.doesNotThrow(() => verifyClaim(complete, (_, draft) => draft.cellSummaries[0].trialRefs.reverse()))
  for (const edit of [
    c => { c.treatmentEstimate = 0 },
    c => { c.absoluteDifference = -99 },
    c => { delete c.uncertainty.upper },
    c => { c.uncertainty.lower = -10.001 },
    c => { c.conclusion = 'harmed' },
    (_, a) => { a.excludedTrialCounts.agent_failure = 0 },
    (_, a) => { a.extensions['https://aen.dev/extensions/aen/min-valid-trials-per-cell'] = 4 },
  ]) assert.throws(() => verifyClaim(complete, edit), /H3 claim missing/)
  const matched = await experiment({ excluded: ['B2', 'T2'] })
  assert.doesNotThrow(() => verifyClaim(matched))
  assert.throws(() => verifyClaim(matched, undefined, 'T2'), /H3 claim missing/)
  const legacy = c => {
    c.counterfactualEligibility = { status: 'eligible', reasonCodes: [] }
    c.conclusion = 'improved'
    c.uncertainty.lower = -20
    c.uncertainty.upper = -1
  }
  for (const options of [
    { applied: [0, 1, undefined] }, { applied: [] }, { base: [10], applied: [1] },
    { otherEvaluator: true }, { otherSeed: true }, { excluded: ['B0', 'T1'] },
  ]) {
    const run = await experiment(options)
    assert.throws(() => verifyClaim(run, legacy), /H3 claim missing/)
  }
})

test('ABS five-arm reports retain misses, reject missing costs and pair exact repetition indices', () => {
  const rows = JSON.parse(readFileSync('benchmarks/abs/example-synthetic.json', 'utf8'))
  const file = join(dir, 'rows.json')
  function run(data) {
    writeFileSync(file, JSON.stringify(data))
    return JSON.parse(execFileSync(process.execPath, ['dist/aen.js', 'abs', 'report', file], { stdio: 'pipe' }))
  }
  const extra = rows.slice(0, 5).map(r => ({ ...r, repeat: 1, runId: r.runId + '-again' }))
  const valid = run([...rows, ...extra])
  const comparison = valid.comparisons.find(c => c.base === 'A' && c.arm === 'D')
  assert.deepEqual([valid.runs, comparison.tasks, comparison.injectionRate, comparison.net], [15, 2, 0.5, 0])
  assert.throws(() => run([{ ...rows[0], costUsd: undefined }, ...rows.slice(1)]), /Invalid ABS trial/)
  assert.throws(() => run([{ ...rows[0], repeat: 1 }, ...rows.slice(1)]), /Incomplete A-E pair/)
})
