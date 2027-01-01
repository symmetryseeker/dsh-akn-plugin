import { z } from 'zod'

const ids = [0, 1, 2, 3]
const receiver = z.int().min(0).max(3)
const key = z.string().min(1).max(256)
const target = z.strictObject({
  scope: key,
  name: key,
  features: z.array(z.int().nonnegative().max(1_000_000)).length(7),
})
const record = target.extend({
  loss: z.array(z.array(z.int().nonnegative().max(1_000_000_000)).length(20)).length(4),
})
export type PortfolioHistory = z.input<typeof record>

function menus(r: number) {
  const out: string[] = []
  for (const a of ids) for (const b of ids) for (const c of ids) for (const d of ids) {
    if (a <= b && b <= c && c <= d && [a,b,c,d].includes(r)) out.push([a,b,c,d].join(''))
  }
  const peers = (s: string) => [...s].filter(x => Number(x) !== r).length
  // Stable sort keeps enumeration (lexicographic) order as the last tie break.
  return Object.freeze(out.sort((a,b) =>
    Number(b === '0123') - Number(a === '0123') || peers(a) - peers(b)))
}

const menusByReceiver = ids.map(menus)

/** Four locally permitted sources, one mandatory local slot. Index losses by this order. */
export function portfolioOptions(r: number) {
  return menusByReceiver[receiver.parse(r)]!
}

/** Offline only. Caller supplies complete paired evaluations for a single
 * authorized snapshot of sources, revisions, task domain and cost definition.
 * A shared scope label checks consistency, it does not confer permissions. */
export function preparePortfolioAllocation(rows: readonly PortfolioHistory[]) {
  const history = z.array(record).min(16).max(10_000).parse(rows)
  const scope = history[0]!.scope
  const known = new Set(history.map(h => h.name))
  if (known.size !== history.length || history.some(h => h.scope !== scope))
    throw new Error('Duplicate task or mixed portfolio scope')
  const sums = (data: PortfolioHistory[]) => ids.map(r =>
    portfolioOptions(r).map((_,i) => data.reduce((s,h) => s+h.loss[r]![i]!, 0)))
  const prior = sums(history)
  const select = (loss: number[][]) => Object.freeze(loss.map((row,r) =>
    portfolioOptions(r)[row.indexOf(Math.min(...row))]!))
  const fixed = select(prior)
  function allocate(input: z.input<typeof target>, mode: 'context' | 'size') {
    const task = target.parse(input)
    if (known.has(task.name) || task.scope !== scope || (mode !== 'context' && mode !== 'size'))
      throw new Error('Unexpected portfolio target')
    const dims = mode === 'size' ? 3 : 7
    const ranked = history.map(h => ({
      h, distance: task.features.slice(0,dims).reduce((d,x,i) => d+Math.abs(x-h.features[i]!), 0),
    }))
    ranked.sort((a,b) => a.distance-b.distance || (a.h.name < b.h.name ? -1 : Number(a.h.name > b.h.name)))
    const nearest = ranked.slice(0,16).map(x => x.h)
    // Clear the denominator to keep comparisons exact within the input bounds.
    const scores = sums(nearest).map((row,r) =>
      row.map((s,i) => history.length*s + 4*prior[r]![i]!))
    return Object.freeze({
      allocation: select(scores),
      neighbors: Object.freeze(nearest.map(h => h.name)),
    })
  }
  return Object.freeze({ fixed, allocate })
}
