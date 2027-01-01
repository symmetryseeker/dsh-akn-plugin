import { z } from 'zod'

const id = z.string().trim().min(1)
const micro = z.int().positive()
const specification = z.strictObject({
  batchSize: z.int().positive(),
  marginBps: z.int().min(0).max(10000),
  roster: z.array(id).min(2),
  criticalMicros: z.strictObject({ lower: micro, upper: micro }),
  capacities: z.array(z.strictObject({ id, possibleGains: z.int().nonnegative() })),
})

export type BatchSeparation = z.input<typeof specification>

/** Label-free design diagnostic for equal-sized, paired top-1 batches.
 * Host supplies an enclosing interval for the positive one-sided t critical value.
 * Each signed batch count is relaxed to allow every integer from zero up to its
 * gain cap, with arbitrary nonpositive outcomes also allowed. Zero SE cannot pass.
 * A possible crossing does not imply power or evidence of improvement. */
export function assessBatchSeparation(raw: BatchSeparation) {
  const { batchSize, marginBps, roster, criticalMicros, capacities } = specification.parse(raw)
  if (criticalMicros.lower > criticalMicros.upper) throw new Error('Invalid critical interval')
  if (new Set(roster).size !== roster.length || capacities.length !== roster.length ||
      !Number.isSafeInteger(roster.length * batchSize)) throw new Error('Invalid batch roster')
  const caps = capacities.map(({id, possibleGains}, i) => {
    if (id !== roster[i] || possibleGains > batchSize) throw new Error('Invalid capacity or order')
    return possibleGains
  }).sort((a,b) => a-b)
  const total = caps.reduce((a,b) => a+b, 0)
  // Explicit work limit for this synchronous integer sweep. Never truncate a roster.
  if (total > 10_000_000) throw new Error('Too many increments for synchronous analysis')
  const n = BigInt(roster.length)
  const nullTotal = n * BigInt(batchSize) * BigInt(marginBps)
  const lower2 = BigInt(criticalMicros.lower) ** 2n
  const upper2 = BigInt(criticalMicros.upper) ** 2n
  let best: { sum: number, squares: bigint, num: bigint, den: bigint } | null = null
  let firstAboveLower: number | null = null, firstAboveUpper: number | null = null
  let sum = 0, squares = 0n, retired = 0
  // For a fixed sum, the smallest sum of squares takes the cheapest available
  // marginal increments in order: 1 for the first gain, 3 for the next, etc.
  // A negative coordinate cannot minimize squares for positive sums.
  for (let level = 0; sum < total; level++) {
    while (retired < caps.length && caps[retired]! <= level) retired++
    const step = BigInt(level) * 2n + 1n
    const active = caps.length - retired
    for (let k = 0; k < active; k++) {
      sum++
      squares += step
      const s = BigInt(sum)
      const excess = s * 10000n - nullTotal
      if (excess <= 0n) continue
      let q = squares
      if (n * q === s*s) {
        // At a constant vector, a one-unit transfer between two batches
        // is the least nonzero variance. A saturated constant cannot move.
        if (sum === total) continue
        q += 2n
      }
      const num = (n - 1n) * excess * excess
      const den = (n * q - s*s) * 10000n ** 2n
      if (!best || num * best.den > best.num * den) best = { sum, squares: q, num, den }
      if (num * 1000000n ** 2n > lower2 * den) firstAboveLower ??= sum
      if (num * 1000000n ** 2n > upper2 * den) firstAboveUpper ??= sum
    }
  }
  const blockedMean = BigInt(total) * 10000n <= nullTotal
  const status = blockedMean ? 'mean-blocked' : !best ? 'zero-variance' :
    firstAboveLower === null ? 'test-blocked' : firstAboveUpper === null ? 'critical-boundary' : 'open'
  return {
    status, opportunities: roster.length * batchSize, activeBatches: caps.filter(k=>k>0).length,
    gainCap: total, meanCapPP: 100 * total / (roster.length * batchSize),
    firstAboveLower, firstAboveUpper,
    peak: best && {
      sum: best.sum, squares: best.squares.toString(),
      numerator: best.num.toString(), denominator: best.den.toString(),
    },
  }
}
