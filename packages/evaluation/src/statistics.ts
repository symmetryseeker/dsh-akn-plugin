import { comparisonStats, type RunMetrics } from '@aen/protocol'

// Keep the public evaluation helpers and protocol evidence replay on the same calculations.
export type RateEstimate = comparisonStats.RateEstimate
export const { mean, sampleStandardDeviation, zForConfidence, wilsonInterval, continuousDifferenceInterval } = comparisonStats

export function passAtK(successRate: number, k: number): number {
  return 1 - (1 - successRate) ** k
}

export function passPowerK(successRate: number, k: number): number {
  return successRate ** k
}

function quantile(values: number[], probability: number): number | undefined {
  if (values.length === 0) return undefined
  const sorted = [...values].sort((left, right) => left - right)
  const index = Math.max(0, Math.ceil(probability * sorted.length) - 1)
  return sorted[index]
}

export function metricSummary(metrics: RunMetrics[], successes: number, validTrials: number) {
  const quality = metrics.flatMap((item) => item.qualityScore === undefined ? [] : [item.qualityScore])
  const cost = metrics.flatMap((item) => item.totalCostUsd === undefined ? [] : [item.totalCostUsd])
  const latency = metrics.flatMap((item) => item.latencyMs === undefined ? [] : [item.latencyMs])
  return {
    sampleSize: validTrials,
    ...(validTrials === 0 ? {} : { successRate: successes / validTrials }),
    ...(mean(quality) === undefined ? {} : { quality: { mean: mean(quality)! } }),
    ...(mean(cost) === undefined ? {} : { costUsd: { mean: mean(cost)! } }),
    ...(latency.length === 0 ? {} : {
      latencyMs: { p50: quantile(latency, 0.5)!, p95: quantile(latency, 0.95)! },
    }),
    method: 'Arithmetic means and nearest-rank latency quantiles over observed values in valid trials. ' +
      `Coverage for quality ${quality.length}/${validTrials}, cost ${cost.length}/${validTrials}, latency ${latency.length}/${validTrials}.`,
  }
}
