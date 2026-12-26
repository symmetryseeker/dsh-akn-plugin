/** Advisory selection for a fixed authorized roster. Each completed row
 * contains net corrections on the same number of held-out probe tasks per
 * peer. The caller keeps current outcomes and all test labels out. */
export function chooseHistoryPeer(
  self: number, roster: number, completed: readonly (readonly number[])[],
  periods: number, requirePositive = false,
) {
  if (!Number.isSafeInteger(roster) || roster < 2 || !Number.isSafeInteger(self) ||
      self < 0 || self >= roster || !Number.isSafeInteger(periods) || periods < 1)
    throw new Error('Invalid window or roster')
  if (!completed.length) return requirePositive ? null : (self+1)%roster
  const totals: number[] = Array(roster).fill(0)
  for (const row of completed.slice(-periods)) {
    if (row.length !== roster || row[self] !== 0) throw new Error('Invalid comparison row')
    for (const [i,n] of row.entries()) {
      const value = totals[i]! + n
      if (!Number.isSafeInteger(n) || !Number.isSafeInteger(value)) throw new Error('Invalid probe score')
      totals[i] = value
    }
  }
  let best = self === 0 ? 1 : 0
  for (let i=0; i<roster; i++) {
    if (i !== self && totals[i]! > totals[best]!) best = i
  }
  return requirePositive && totals[best]! <= 0 ? null : best
}
