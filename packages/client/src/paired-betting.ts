// Keep the design screen and the paired confidence sequence on exactly the
// same fixed bets. Neither caller selects fractions from the observations.
export const pairedBets = [1 / 32, 1 / 16, 1 / 8, 1 / 4, 1 / 2, 3 / 4] as const

export function logBetMixture(logs: number[]) {
  const top = Math.max(...logs)
  return top + Math.log(logs.reduce((s, x) => s + Math.exp(x - top), 0) / logs.length)
}

export function logPairedEvidence(xs: number[], m: number) {
  return logBetMixture(pairedBets.map(f => {
    let total = 0
    for (const x of xs) total += Math.log1p(f * (x / m - 1))
    return total
  }))
}
