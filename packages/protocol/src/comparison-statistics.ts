import type { BenchmarkTask, EvaluationTrial, RunObservation } from './schemas.js'

export interface ObservedTrial {
  trial: EvaluationTrial
  observation: RunObservation
}

export function permittedExclusion(status: string) {
  return ['infra_error', 'grader_error', 'aborted'].includes(status)
}

export function agreesWithSchedule(o: RunObservation, b: BenchmarkTask) {
  const actual = o.experiment
  return (actual?.randomization === undefined || actual.randomization === b.trialPlan.randomization) &&
    (actual?.seedPolicy === undefined || b.trialPlan.seedPolicy === undefined || actual.seedPolicy === b.trialPlan.seedPolicy)
}

/** Compare surviving trials by scheduled position, independent of serialization order. */
export function pairingIssue(baseline: ObservedTrial[], treatment: ObservedTrial[]) {
  if (baseline.length !== treatment.length) return 'UNPAIRED_VALID_TRIALS'
  const byIndex = new Map(baseline.map(row => [row.trial.trialIndex, row]))
  for (const { trial, observation } of treatment) {
    const other = byIndex.get(trial.trialIndex)
    if (!other || other.trial.attemptIndex !== trial.attemptIndex) return 'UNPAIRED_VALID_TRIALS'
    if (other.observation.evaluatorRef !== observation.evaluatorRef) return 'EVALUATOR_CHANGED_BETWEEN_ARMS'
  }
}

export function continuousValues(rows: ObservedTrial[], metric: string) {
  const field = metric === 'quality' ? 'qualityScore' : metric === 'cost_usd' ? 'totalCostUsd'
    : metric === 'latency_ms' ? 'latencyMs' : undefined
  if (!field) return []
  return rows.map(row => row.observation.metrics[field]).filter(value => value !== undefined)
}

export function intervalConclusion(metric: string, lower: number, upper: number) {
  const higherIsBetter = metric === 'success_rate' || metric === 'quality'
  if (lower > 0) return higherIsBetter ? 'improved' : 'harmed'
  if (upper < 0) return higherIsBetter ? 'harmed' : 'improved'
  return 'no_significant_difference'
}

export interface RateEstimate {
  estimate: number
  lower: number
  upper: number
  method: string
}

/** Acklam inverse-normal approximation for preregistered confidence levels. */
function inverseNormal(probability: number): number {
  if (!(probability > 0 && probability < 1)) throw new Error('probability must be between 0 and 1')
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239]
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572]
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783]
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416]
  const low = 0.02425
  const high = 1 - low
  if (probability < low) {
    const q = Math.sqrt(-2 * Math.log(probability))
    return (((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) /
      ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1)
  }
  if (probability > high) {
    const q = Math.sqrt(-2 * Math.log(1 - probability))
    return -(((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) /
      ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1)
  }
  const q = probability - 0.5
  const r = q * q
  return (((((a[0]! * r + a[1]!) * r + a[2]!) * r + a[3]!) * r + a[4]!) * r + a[5]!) * q /
    (((((b[0]! * r + b[1]!) * r + b[2]!) * r + b[3]!) * r + b[4]!) * r + 1)
}

export function zForConfidence(confidenceLevel: number): number {
  if (!(confidenceLevel > 0 && confidenceLevel < 1)) {
    throw new Error('confidenceLevel must be between 0 and 1')
  }
  return inverseNormal(0.5 + confidenceLevel / 2)
}

export function wilsonInterval(successes: number, total: number, confidenceLevel: number): RateEstimate {
  if (!Number.isSafeInteger(successes) || !Number.isSafeInteger(total) || successes < 0 || total < successes) {
    throw new Error('invalid binomial counts')
  }
  if (total === 0) throw new Error('Wilson interval requires at least one trial')
  const z = zForConfidence(confidenceLevel)
  const p = successes / total
  const z2 = z * z
  const denominator = 1 + z2 / total
  const center = (p + z2 / (2 * total)) / denominator
  const half = z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total) / denominator
  return {
    estimate: p,
    lower: Math.max(0, center - half),
    upper: Math.min(1, center + half),
    method: `Wilson score interval (${confidenceLevel})`,
  }
}

export function mean(values: number[]): number | undefined {
  if (values.length === 0) return undefined
  // Repeated prices such as 0.1 must not acquire variance from summation.
  if (values.every(value => value === values[0])) return values[0]
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

export function sampleStandardDeviation(values: number[]): number | undefined {
  if (values.length < 2) return undefined
  const average = mean(values)!
  const variance = values.reduce((sum, value) => sum + (value - average) ** 2, 0) / (values.length - 1)
  return Math.sqrt(variance)
}

export function continuousDifferenceInterval(
  baseline: number[],
  treatment: number[],
  confidenceLevel: number,
): { baseline: number; treatment: number; difference: number; lower?: number; upper?: number; method: string } | undefined {
  const baselineMean = mean(baseline)
  const treatmentMean = mean(treatment)
  if (baselineMean === undefined || treatmentMean === undefined) return undefined
  const difference = treatmentMean - baselineMean
  const baselineSd = sampleStandardDeviation(baseline)
  const treatmentSd = sampleStandardDeviation(treatment)
  if (baselineSd === undefined || treatmentSd === undefined || (baselineSd === 0 && treatmentSd === 0)) {
    return { baseline: baselineMean, treatment: treatmentMean, difference, method: 'difference of arithmetic means; interval unavailable' }
  }
  const standardError = Math.sqrt((baselineSd ** 2) / baseline.length + (treatmentSd ** 2) / treatment.length)
  const z = zForConfidence(confidenceLevel)
  return {
    baseline: baselineMean,
    treatment: treatmentMean,
    difference,
    lower: difference - z * standardError,
    upper: difference + z * standardError,
    method: `normal Welch-style difference interval (${confidenceLevel})`,
  }
}
