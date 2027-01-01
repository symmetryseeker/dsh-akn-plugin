import { z } from 'zod'
import { resolveEvidenceAction } from './evidence-challenge.js'

const index = z.int().nonnegative()
const vector = z.array(index.max(1_000_000)).min(2).max(1024).refine(v =>
  Math.abs(v.reduce((a,b) => a+b, 0) - 1_000_000) <= v.length / 2)
const request = z.strictObject({
  sources: z.array(index).length(4),
  budget: index,
  rank: z.enum(['peer', 'private']),
  rows: z.array(z.strictObject({ item: index, local: vector, peers: z.array(vector).length(3) })).min(1),
})
const panel = z.strictObject({ item: index, counts: z.array(index.max(1_000_000)).min(2).max(1024) })
export type ChallengeBatch = z.input<typeof request>

function top(v: number[]) {
  return v.indexOf(Math.max(...v))
}

/** Isolated replay of a finite authorized batch. Inputs are model scores, never
 * true labels. A panel is another measurement, not a provenance certificate.
 * The host controls which local report IDs and panel IDs the caller may use. */
export function allocateChallenges(raw: ChallengeBatch) {
  const p = request.parse(raw)
  if (new Set(p.sources).size !== 4 || new Set(p.rows.map(r => r.item)).size !== p.rows.length)
    throw new Error('Duplicate batch origin or item')
  const size = p.rows[0]!.local.length
  const candidates = p.rows.map(({item, local, peers}, pos) => {
    if (local.length !== size || peers.some(x => x.length !== size)) throw new Error('Incompatible class set')
    const total = local.map((_, i) => peers.reduce((s, v) => s + v[i]!, 0))
    const current = top(local), proposed = top(total)
    const votes = peers.map(top)
    const eligible = current !== proposed &&
      votes.filter(v => v === proposed).length > votes.filter(v => v === current).length
    const priority = p.rank === 'peer'
      ? total[proposed]! - total[current]! - 3 * (local[current]! - local[proposed]!)
      : Math.max(...local.filter((_, i) => i !== current)) - local[current]!
    return { item, pos, current, proposed, eligible, priority }
  })
  const scheduled = candidates.filter(x => x.eligible)
    .sort((a,b) => b.priority - a.priority || a.pos - b.pos).slice(0, p.budget)
  let consumed = false
  return Object.freeze({
    requests: Object.freeze(scheduled.map(x => x.item)),
    decisions: Object.freeze(candidates.map(x => Object.freeze({...x}))),
    resolve(read: (item: number) => z.input<typeof panel>) {
      if (consumed) throw new Error('Closed batch')
      consumed = true
      const answers: (number | null)[] = candidates.map(x => x.current)
      for (const x of scheduled) {
        const {item, counts} = panel.parse(read(x.item))
        const n = counts.reduce((a,b) => a+b, 0)
        if (item !== x.item || counts.length !== size || !n) throw new Error('Invalid evidence panel')
        const majority = counts.findIndex(k => k*2 > n)
        const judge = (k: number) => majority < 0 ? 'unknown' : majority === k ? 'supported' : 'refuted'
        const action = resolveEvidenceAction(judge(x.proposed), judge(x.current))
        if (action === 'revert') answers[x.pos] = x.proposed
        if (action === 'hold') answers[x.pos] = null
      }
      return Object.freeze(answers)
    },
  })
}
