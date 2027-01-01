import { z } from 'zod'

const index = z.int().nonnegative()
const ticks = z.array(index.max(1_000_000)).min(2).max(1024).refine(v =>
  Math.abs(v.reduce((a,b) => a+b, 0) - 1_000_000) <= v.length / 2)
const weight = z.strictObject({ model:z.number().positive().max(16), vote:z.number().nonnegative().max(16) })
const input = z.strictObject({
  sources:z.array(index).min(1).max(128),
  budget:index,
  pooled:weight,
  contexts:z.array(z.strictObject({ context:index, weights:weight })).min(1),
  rows:z.array(z.strictObject({ item:index, context:index, reports:z.array(ticks) })).min(1),
})
const panel = z.strictObject({
  item:index, counts:z.array(index.max(1_000_000)).min(2).max(1024),
})
export type ReproposalBatch = z.input<typeof input>

function sum(xs:number[]) {
  return xs.reduce((a,b) => a+b, 0)
}

/** Offline comparisons on a host-authorized batch. Context and weights must be
 * fixed before any read. No grant is made here. Distinct IDs do not imply
 * independent sources. The same observation feeds every counterfactual. */
export function prepareReproposals(raw: ReproposalBatch) {
  const { sources, budget, pooled, contexts, rows } = input.parse(raw)
  const byContext = new Map(contexts.map(c => [c.context, c.weights]))
  if (new Set(sources).size !== sources.length || byContext.size !== contexts.length ||
      new Set(rows.map(r => r.item)).size !== rows.length) throw new Error('Duplicate binding')
  const width = rows[0]!.reports[0]?.length
  const prepared = rows.map(({ item, context, reports }, pos) => {
    const weights = byContext.get(context)
    if (!weights || reports.length !== sources.length || reports.some(r => r.length !== width))
      throw new Error('Missing context or mismatched report roster')
    const scores = reports[0]!.map((_, j) => sum(reports.map(r => r[j]!)))
    const order = scores.map((_, j) => j).sort((i,j) => scores[j]! - scores[i]! || i-j)
    const current = order[0]!
    return { item, context, weights, scores, order, current, pos, gap:scores[current]! - scores[order[1]!]! }
  })
  const schedule = [...prepared].sort((a,b) => a.gap-b.gap || a.pos-b.pos).slice(0, budget)
  let closed = false
  return Object.freeze({
    requests:Object.freeze(schedule.map(x => x.item)),
    resolve(read:(item:number) => z.input<typeof panel>) {
      if (closed) throw new Error('Closed batch')
      closed = true
      const observed = new Map<number, number[]>()
      for (const {item} of schedule) {
        const observation = panel.parse(read(item))
        if (observation.item !== item || observation.counts.length !== width || !sum(observation.counts))
          throw new Error('Invalid panel binding or empty counts')
        observed.set(item, observation.counts)
      }
      return prepared.map(({ item, context, weights, scores, order, current }) => {
        const counts = observed.get(item)
        if (!counts) return { item, context, votes:0, current, limited:current, majority:current,
          fixed:current, pooled:current, plurality:current, reopened:current }
        // The order already encodes both tie-breaks. Never change a tie.
        const pick = (v:number[], limit=order.length) => order.slice(0,limit)
          .reduce((best,j) => v[j]! > v[best]! ? j : best)
        const fused = (w:z.input<typeof weight>) => scores.map((s,j) => Math.round(
          1e6 * (w.model * Math.log(Math.max(1,s)/(sources.length*1e6)) + w.vote * counts[j]!)))
        const contextual = fused(weights)
        const plurality = pick(counts), votes = sum(counts)
        return { item, context, votes, current, limited:pick(contextual,2),
          majority:counts[plurality]! * 2 > votes ? plurality : current,
          fixed:pick(fused({model:1,vote:1})), pooled:pick(fused(pooled)),
          plurality, reopened:pick(contextual) }
      })
    },
  })
}
