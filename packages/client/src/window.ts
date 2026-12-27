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

/** Paired predictions on a completed calibration window. A null prediction
 * means no match (always wrong). A null label means feedback never arrived.
 * Missing labels are not imputed. Bounds describe this window only. */
export interface PartialProbe {
  own: number | null
  assisted: number | null
  label: number | null
}

export function probeUtilityBounds(probes: readonly PartialProbe[], lossWeight: number) {
  if (!Number.isFinite(lossWeight) || lossWeight <= 0) throw new Error('Invalid loss weight')
  let gains = 0, losses = 0, missing = 0, atRisk = 0, possibleGains = 0
  for (const {own,assisted,label} of probes) {
    for (const x of [own,assisted,label]) {
      if (x !== null && (!Number.isSafeInteger(x) || x < 0)) throw new Error('Invalid probe value')
    }
    if (label === null) {
      missing++
      if (own !== assisted) {
        if (own !== null) atRisk++
        if (assisted !== null) possibleGains++
      }
    } else if (own !== assisted) {
      if (own === label) losses++
      if (assisted === label) gains++
    }
  }
  const observed = gains - lossWeight*losses
  const lower = gains - lossWeight*(losses+atRisk)
  const upper = observed + possibleGains
  if (!Number.isFinite(lower)) throw new Error('Probe utility overflow')
  return {gains,losses,missing,atRisk,possibleGains,observed,lower,upper}
}
