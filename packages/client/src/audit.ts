/** Total utility for a fixed candidate. The certainty stratum is complete.
 * The sample must be uniform without replacement from all remaining rows. */
export function estimateAuditTotal(
  locked: readonly number[], sampled: readonly number[], population: number,
) {
  const remaining = population - locked.length
  if (!Number.isSafeInteger(population) || population < 1 || sampled.length > remaining ||
      (remaining > 0 && !sampled.length)) throw new Error('Invalid audit design')
  const sum = (values: readonly number[]) => values.reduce((v,x) => v+x,0)
  const total = sum(locked) + (remaining ? sum(sampled)*(remaining/sampled.length) : 0)
  if (!Number.isFinite(total)) throw new Error('Non-finite audit score')
  return total
}

export type FeedbackWindow = 'arrival' | 'recent' | 'ttl' | 'prefix'

/** Array index is the zero-based observation epoch. Return only the indices
 * available as of now, ordered oldest first. TTL uses calendar age. */
export function deliveredPeriods(
  arrivals: readonly number[], now: number, rule: FeedbackWindow, width = 2,
) {
  if (![now,width].every(Number.isSafeInteger) || now < 0 || width < 1 ||
      !['arrival','recent','ttl','prefix'].includes(rule)) throw new Error('Invalid feedback window')
  const eligible: number[] = []
  for (const [epoch,arrival] of arrivals.entries()) {
    if (!Number.isSafeInteger(arrival) || arrival <= epoch) throw new Error('Invalid arrival')
    if (arrival <= now && (rule !== 'ttl' || epoch >= now-width)) eligible.push(epoch)
  }
  if (rule === 'arrival') eligible.sort((a,b) => arrivals[a]! - arrivals[b]! || a-b)
  return rule === 'prefix' ? eligible : eligible.slice(-width)
}
