import { canonicalJson, sha256, type JsonRecord } from './digest.js'
import { matchScope } from './applicability.js'
import type { BenchmarkTask, EvaluationAggregate, EvaluationTrial, ExperienceRevision, GraderDefinition, RunObservation } from './schemas.js'

import { ABS_KEY, absIssues, assertBenchmarkCriteria, type AbsMetadata } from './abs.js'
import * as comparisonStats from './comparison-statistics.js'
export { comparisonStats }

export function assertUniqueTrials(trials: EvaluationTrial[]): void {
  const digests = new Set<string>(), observations = new Set<string>(), coordinates = new Set<string>()
  for (const t of trials) {
    const key = canonicalJson([t.experimentId, t.benchmarkRef.digest, t.cellId, t.trialIndex, t.attemptIndex])
    if (digests.has(t.digest) || observations.has(t.runObservationRef.digest) || coordinates.has(key)) {
      throw new Error('Duplicate trial, observation or trial coordinates: ' + t.trialId)
    }
    digests.add(t.digest)
    observations.add(t.runObservationRef.digest)
    coordinates.add(key)
  }
}

// Provenance counts describe dependence. They are not independent replications or H4.
export function evidenceCounts(observations: RunObservation[]) {
  const unique = [...new Map(observations.map(o => [o.digest, o])).values()]
  const groups = new Set<string>()
  let incomplete = 0
  for (const o of unique) {
    const i = o.independence
    if (!i.modelFamily || !i.fixtureOriginHash) incomplete++
    else groups.add(canonicalJson([i.organizationIdHash ?? i.evaluatorActor.actorId, i.modelFamily, i.fixtureOriginHash]))
  }
  return {
    observations: observations.length, uniqueObservations: unique.length,
    evaluators: new Set(unique.map(o => o.independence.evaluatorActor.actorId)).size,
    modelFamilies: new Set(unique.map(o => o.independence.modelFamily).filter(Boolean)).size,
    fixtures: new Set(unique.map(o => o.independence.fixtureOriginHash).filter(Boolean)).size,
    provenanceGroups: groups.size, incomplete,
  }
}

// Conservative 95% minimum for the ranking bonus, independently of the reported interval.
function wilsonBound(p: number, n: number, sign: number) {
  const z = 1.959963984540054
  return (p + z*z / (2*n) + sign*z*Math.sqrt((p*(1-p) + z*z/(4*n))/n)) / (1 + z*z/n)
}

const modeKey = 'https://aen.dev/extensions/aen/evaluation-execution-mode'
type Lookup = (digest: string) => JsonRecord | undefined

export const TREATMENT_STRATEGY_KEY = 'https://aen.dev/extensions/aen/treatment-strategy-v1'

/** Evidence references change during promotion. The actions and decision rules must not change. */
export function treatmentStrategyDigest(experience: ExperienceRevision) {
  const { recipe, summary, intendedUses, outOfScopeUses, knownFailureModes } = experience
  const strategy = recipe === undefined
    ? { summary, intendedUses, outOfScopeUses, knownFailureModes }
    : { ...recipe, steps: recipe.steps.map(({ evidenceRefs: _refs, ...step }) => step) }
  return sha256(canonicalJson({ kind: experience.kind, strategy }))
}

/** Count scheduled positions including excluded outcomes, never retries as new repetitions. */
export function coversTrialPlan(indices: number[], repetitions: number): boolean {
  return indices.length === repetitions && new Set(indices).size === repetitions &&
    indices.every(i => Number.isSafeInteger(i) && i >= 0 && i < repetitions)
}

type Summary = Pick<EvaluationAggregate, 'validTrials' | 'excludedTrialCounts' | 'statusCounts'>
type Comparison = EvaluationAggregate['comparisons'][number]
type Arm = comparisonStats.ObservedTrial[]

function countsAgree(summary: Summary, trials: EvaluationTrial[]) {
  const counts = new Map<string, number>()
  for (const t of trials) counts.set(t.status, (counts.get(t.status) ?? 0) + 1)
  if ([...counts].some(([status, n]) => summary.statusCounts[status] !== n) ||
      Object.entries(summary.statusCounts).some(([status, n]) => n !== (counts.get(status) ?? 0))) return false
  let excluded = 0
  for (const [status, n] of Object.entries(summary.excludedTrialCounts)) {
    if (!comparisonStats.permittedExclusion(status) || n !== (counts.get(status) ?? 0)) return false
    excluded += n
  }
  return summary.validTrials === trials.length - excluded
}

// Replay the measurements, including confidence bounds, before accepting a
// reported conclusion. Allow rounding differences and wider intervals.
function replayComparison(c: Comparison, baseline: Arm, treatment: Arm, successes: [number, number]) {
  const { lower, upper, confidenceLevel } = c.uncertainty
  if (lower === undefined || upper === undefined || !(lower < upper) ||
      !(confidenceLevel > 0 && 0.5 + confidenceLevel / 2 < 1)) return false
  let a: number, b: number, lo: number, hi: number
  if (c.primaryMetric === 'success_rate') {
    const x = comparisonStats.wilsonInterval(successes[0], baseline.length, confidenceLevel)
    const y = comparisonStats.wilsonInterval(successes[1], treatment.length, confidenceLevel)
    a = x.estimate
    b = y.estimate
    lo = y.lower - x.upper
    hi = y.upper - x.lower
  } else {
    const x = comparisonStats.continuousValues(baseline, c.primaryMetric)
    const y = comparisonStats.continuousValues(treatment, c.primaryMetric)
    if (x.length !== baseline.length || y.length !== treatment.length) return false
    const interval = comparisonStats.continuousDifferenceInterval(x, y, confidenceLevel)
    if (interval?.lower === undefined || interval.upper === undefined || !(interval.lower < interval.upper)) return false
    a = interval.baseline
    b = interval.treatment
    lo = interval.lower
    hi = interval.upper
  }
  if (![a, b, lo, hi].every(Number.isFinite)) return false
  const close = (x: number, y: number) => Math.abs(x - y) <= Number.EPSILON * 64 * Math.max(Math.abs(x), Math.abs(y))
  return close(c.baselineEstimate, a) && close(c.treatmentEstimate, b) && close(c.absoluteDifference, b - a) &&
    (lower <= lo || close(lower, lo)) && (upper >= hi || close(upper, hi)) &&
    c.conclusion === comparisonStats.intervalConclusion(c.primaryMetric, lower, upper)
}

/** Bind each causal claim to an actual treatment and its prior public revision (ADR-0013). */
export function claimSupport(experience: ExperienceRevision, lookup: Lookup) {
  const supported = new Set<string>()
  const transfers = new Map<string, Set<string>>()
  const negative = new Set<string>()
  const claims = experience.claims.filter(c => c.evidenceLevel === 'H3')
  const prior = experience.supersedes
  if (!claims.length || !prior || prior.experienceId !== experience.experienceId || prior.revision >= experience.revision) {
    return { supported, transfers, negative }
  }
  const strategy = treatmentStrategyDigest(experience)
  // A promoted contribution can reference an earlier public revision outside its own graph.
  // If it is locally available, check it too and allow older trials without the strategy marker.
  const predecessor = lookup(prior.digest) as ExperienceRevision | undefined
  if (predecessor && (predecessor.objectType !== 'experience_revision' ||
      predecessor.digest !== prior.digest || predecessor.revision !== prior.revision ||
      predecessor.experienceId !== prior.experienceId || treatmentStrategyDigest(predecessor) !== strategy)) {
    return { supported, transfers, negative }
  }
  for (const link of experience.relations) {
    if (link.type !== 'evaluated_on' || link.target.objectType !== 'evaluation_aggregate') continue
    const a = lookup(link.target.digest) as EvaluationAggregate | undefined
    if (a?.objectType !== 'evaluation_aggregate' || a.benchmarkRefs.length !== 1) continue
    const b = lookup(a.benchmarkRefs[0]!.digest) as BenchmarkTask | undefined
    if (b?.objectType !== 'benchmark_task' || b.validity.status !== 'validated') continue
    assertBenchmarkCriteria(b)
    const meta = b.extensions?.[ABS_KEY] as AbsMetadata | undefined
    const absDeclared = Object.hasOwn(b.extensions ?? {}, ABS_KEY)
    if (absDeclared && absIssues(b, b.graderRefs.map(ref => lookup(ref.digest)).filter(Boolean) as GraderDefinition[], true).length) continue
    const trials = a.trialRefs.map(r => lookup(r.digest) as EvaluationTrial | undefined)
    if (trials.some(t => t?.objectType !== 'evaluation_trial' || t.benchmarkRef.digest !== b.digest)) continue
    const all = trials as EvaluationTrial[]
    assertUniqueTrials(all)
    const byDigest = new Map(all.map(t => [t.digest, t]))
    const cells = a.cellSummaries.flatMap(cell => cell.trialRefs.map(r => r.digest))
    if (a.totalTrials !== all.length || cells.length !== all.length || new Set(cells).size !== all.length ||
      cells.some(d => !byDigest.has(d)) || !countsAgree(a, all)) continue
    const minimum = a.extensions?.['https://aen.dev/extensions/aen/min-valid-trials-per-cell'] ?? 1
    const level = a.extensions?.['https://aen.dev/extensions/aen/confidence-level']
    if (typeof minimum !== 'number' || !Number.isSafeInteger(minimum) || minimum < 1) continue
    for (const comparison of a.comparisons) {
      if (comparison.counterfactualEligibility.status !== 'eligible' || comparison.confounders.length ||
          comparison.comparisonKind !== 'experience_uplift' || comparison.primaryMetric !== b.trialPlan.primaryMetric ||
          (level !== undefined && level !== comparison.uncertainty.confidenceLevel)) continue
      const baseline = a.cellSummaries.find(c => c.cellId === comparison.baselineCellId)
      const treatment = a.cellSummaries.find(c => c.cellId === comparison.treatmentCellId)
      if (baseline?.treatment !== 'baseline' || treatment?.treatment !== 'experience_applied') continue
      const configurations = new Set<string>()
      const arms: [Arm, Arm] = [[], []]
      const valid = [baseline, treatment].every(cell => {
        if (cell.validTrials < minimum || cell.totalTrials !== cell.trialRefs.length) return false
        const arm = cell === baseline ? arms[0] : arms[1]
        const cellTrials = cell.trialRefs.map(ref => byDigest.get(ref.digest)!)
        if (!countsAgree(cell, cellTrials)) return false
        const indices: number[] = []
        let successes = 0
        const resolved = cellTrials.every(t => {
          if (t.cellId !== cell.cellId || t.experimentId !== a.experimentId ||
              Object.hasOwn(cell.excludedTrialCounts, t.status) !== Object.hasOwn(a.excludedTrialCounts, t.status)) return false
          indices.push(t.trialIndex)
          const o = lookup(t.runObservationRef.digest) as RunObservation | undefined
          const mode = t.extensions?.[modeKey]
          if (!o || o.objectType !== 'observation' || !['recorded_run','live'].includes(String(mode)) ||
              mode !== o.extensions?.[modeKey] || o.treatment !== cell.treatment || o.taskRef !== b.benchmarkId ||
              o.experiment?.experimentId !== a.experimentId || o.experiment.cellId !== t.cellId ||
              o.experiment.trialIndex !== t.trialIndex || o.experiment.attemptIndex !== t.attemptIndex ||
              !comparisonStats.agreesWithSchedule(o, b)) return false
          if (!Object.hasOwn(cell.excludedTrialCounts, t.status)) {
            arm.push({ trial: t, observation: o })
            if (t.status === 'success' && o.outcome === 'success' && b.task.acceptance.every(c =>
              !c.required || t.graderResults.some(g => g.criterionId === c.id && g.passed))) successes++
          }
          const { observedAt, ...model } = o.configurationCell.model
          const { capturedAt, ...environment } = o.configurationCell.environment
          configurations.add(canonicalJson([model, o.configurationCell.harnessConfigurationDigest, environment]))
          if (cell === baseline) return o.experienceRef === undefined
          const measured = t.extensions?.[TREATMENT_STRATEGY_KEY]
          if (measured === undefined ? !predecessor : measured !== strategy) return false
          return o.experienceRef?.digest === prior.digest && o.experienceRef.revision === prior.revision &&
            o.experienceRef.experienceId === prior.experienceId
        })
        if (!resolved || !coversTrialPlan(indices, b.trialPlan.repetitions) ||
            arm.length !== cell.validTrials || successes !== cell.successes) return false
        return true
      })
      if (!valid || configurations.size !== 1 || comparisonStats.pairingIssue(...arms) ||
          !replayComparison(comparison, ...arms, [baseline.successes, treatment.successes])) continue
      for (const claim of claims) {
        if (claim.mode !== 'causal' || !arms[1].some(({ observation: o }) =>
          claim.supportingEvidenceRefs.some(r => r.objectType === 'observation' && r.digest === o.digest) &&
          ['compatible', 'exact'].includes(matchScope(claim.scope, { context: o.configurationCell, taskFamilies: b.task.taxonomy }))
        )) continue
        supported.add(claim.claimId)
        if (comparison.conclusion === 'harmed') negative.add(claim.claimId)
        if (b.suiteKind === 'transfer' && meta && meta.distance !== 'D0' && comparison.primaryMetric === 'success_rate' &&
            baseline.totalTrials === baseline.validTrials && treatment.totalTrials === treatment.validTrials &&
            comparison.conclusion === 'improved' && comparison.uncertainty.confidenceLevel >= 0.95 &&
            (comparison.uncertainty.lower ?? 0) > 0 && !claim.contradictingEvidenceRefs.length &&
            wilsonBound(treatment.successes / treatment.validTrials, treatment.validTrials, -1) >
              wilsonBound(baseline.successes / baseline.validTrials, baseline.validTrials, 1)) {
          const families = transfers.get(claim.claimId) ?? new Set<string>()
          families.add(b.task.taxonomy[0]!)
          transfers.set(claim.claimId, families)
        }
      }
    }
  }
  return { supported, transfers, negative }
}

export function assertClaimSupport(experience: ExperienceRevision, objects: readonly JsonRecord[]): void {
  const byDigest = new Map(objects.map(o => [String(o.digest), o]))
  const { supported } = claimSupport(experience, digest => byDigest.get(digest))
  const ids = new Set<string>()
  for (const c of experience.claims) {
    if (ids.has(c.claimId)) throw new Error('Duplicate claim id: ' + c.claimId)
    ids.add(c.claimId)
    if (c.evidenceLevel === 'H3' && !supported.has(c.claimId)) {
      throw new Error('H3 claim missing matching eligible treatment evidence: ' + c.claimId)
    }
  }
}
