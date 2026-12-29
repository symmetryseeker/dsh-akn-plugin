import assert from 'node:assert/strict'

// Planning only. No level, label, score or search output is an input.
// Compute the FINAL lower-endpoint rejection region from the registered
// discrete mixture, conditional on the number of regressions.
export const design = {
  correction: 1, regression: 1.5, armCostCap: 0.015, minimumNet: 0.010,
  familySize: 1, familyAlpha: 0.05,
}
const fractions = [1/32, 1/16, 1/8, 1/4, 1/2, 3/4]

function pmf(n, p) {
  assert.ok(Number.isSafeInteger(n) && n >= 0 && p >= 0 && p <= 1)
  const weights = Array(n + 1).fill(0)
  const mode = Math.min(n, Math.floor((n + 1) * p))
  weights[mode] = 1
  if (p !== 0 && p !== 1) {
    for (let i = mode; i < n; i++) weights[i+1] = weights[i] * (n-i) / (i+1) * p / (1-p)
    for (let i = mode; i > 0; i--) weights[i-1] = weights[i] * i / (n-i+1) * (1-p) / p
  }
  const total = weights.reduce((a,b) => a+b, 0)
  return weights.map(w => w / total)
}

export function rejectionFrontier(n, extra) {
  assert.ok(Number.isSafeInteger(n) && n > 0 && Math.abs(extra) <= design.armCostCap)
  const { correction, regression, minimumNet, armCostCap, familySize, familyAlpha } = design
  const base = regression + armCostCap
  const logs = fractions.map(f => [correction, -regression, 0].map(u =>
    Math.log1p(f * ((u - extra + base) / (minimumNet + base) - 1))))
  const target = Math.log(2 * familySize / familyAlpha) + 1e-12 * n
  return Array.from({ length: n + 1 }, (_, losses) => {
    let lo = 0, hi = n - losses + 1
    while (lo < hi) {
      const gains = Math.floor((lo + hi) / 2)
      const values = logs.map(([g,l,z]) => gains*g + losses*l + (n-gains-losses)*z)
      const top = Math.max(...values)
      const logE = top + Math.log(values.reduce((s, v) => s + Math.exp(v - top), 0) / values.length)
      if (logE > target) hi = gains
      else lo = gains + 1
    }
    return lo
  })
}

// Trinomial sum via L ~ Bin(n,l), G|L ~ Bin(n-L,g/(1-l)). No Monte Carlo.
export function probability(frontier, g, l) {
  const n = frontier.length - 1
  assert.ok(g >= 0 && l >= 0 && g+l <= 1)
  let p = 0
  for (const [lost, weight] of pmf(n, l).entries()) {
    if (!weight || frontier[lost] > n - lost) continue
    const mass = pmf(n - lost, l === 1 ? 0 : Math.min(1, g / (1-l)))
    let tail = 0
    for (let k = frontier[lost]; k < mass.length; k++) tail += mass[k]
    p += weight * tail
  }
  return Math.min(1, p)
}

export function scenarios(pools) {
  const extra = 0.001
  const frontier = rejectionFrontier(pools, extra)
  return [0.01, 0.03, 0.05].map(regressionRate => {
    const at = net => probability(frontier, net + extra + design.regression * regressionRate, regressionRate)
    const rates = [0.01, 0.02, 0.03, 0.04, 0.05].map(net => ({
      net, probability: +at(net).toFixed(6),
    }))
    let lo = 10, hi = 501
    while (lo < hi) {
      const i = Math.floor((lo + hi) / 2)
      if (at(i / 1000) >= 0.8) hi = i
      else lo = i + 1
    }
    return { pools, extra, regressionRate, rates, first80PerThousand: lo === 501 ? null : lo }
  })
}
