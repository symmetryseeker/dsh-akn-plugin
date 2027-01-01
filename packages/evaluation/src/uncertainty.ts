import { z } from 'zod'

const count = z.int().min(0).max(100_000)
const totals = z.strictObject({correct: count, wrong: count, unresolved: count})
const panel = z.strictObject({
  // Require the whole roster. An omitted pair cannot be interpreted as zero treatment.
  blocks: z.array(z.string().min(1).max(128)).min(1).max(10_000),
  pairs: z.array(z.strictObject({
    block: z.string().min(1).max(128), baseline: totals, candidate: totals,
  })).min(1).max(10_000),
  minimumGainBps: z.int().min(0).max(10_000),
  reviewLimitPerBlock: count,
})
export type UncertaintyPanel = z.input<typeof panel>
type Totals = z.output<typeof totals>
const size = (a: Totals) => a.correct + a.wrong + a.unresolved

/** Offline ABS diagnostic for a single labelled task and matched blocks.
 * The host verifies labels, identities and the frozen roster. No agent matching
 * within a block is assumed. Each marginal interval is sharp in isolation. */
export function auditUncertaintyReview(raw: UncertaintyPanel) {
  const p = panel.parse(raw)
  const remaining = new Set(p.blocks)
  if (remaining.size !== p.blocks.length) throw new Error('Duplicate block in roster')
  let n = 0, dc = 0, dw = 0, vb = 0, vc = 0
  const transitions = {
    newCorrect: [0, 0] as [number, number],
    wrongToCorrect: [0, 0] as [number, number],
    correctToWrong: [0, 0] as [number, number],
    wrongToUnresolved: [0, 0] as [number, number],
    correctToUnresolved: [0, 0] as [number, number],
  }
  for (const {block, baseline: b, candidate: c} of p.pairs) {
    if (!remaining.delete(block)) throw new Error('Duplicate or unknown review block')
    const m = size(b)
    if (m === 0 || m !== size(c)) throw new Error('Unmatched review totals')
    n += m
    dc += c.correct - b.correct
    dw += c.wrong - b.wrong
    vb += Math.min(p.reviewLimitPerBlock, b.unresolved)
    vc += Math.min(p.reviewLimitPerBlock, c.unresolved)
    function add(range: [number, number], x: number, y: number) {
      range[0] += Math.max(0, x + y - m)
      range[1] += Math.min(x, y)
    }
    add(transitions.newCorrect, m - b.correct, c.correct)
    add(transitions.wrongToCorrect, b.wrong, c.correct)
    add(transitions.correctToWrong, b.correct, c.wrong)
    add(transitions.wrongToUnresolved, b.wrong, c.unresolved)
    add(transitions.correctToUnresolved, b.correct, c.unresolved)
  }
  if (remaining.size) throw new Error('Missing review block')
  // Both policies may refer up to the same cap. Perfect review in one arm
  // need not imply an advantage over the other's perfect review.
  const eligible: number[] = []
  for (let q = 0; q <= 100; q++) {
    const correct100 = 100 * dc + q * (vc - vb)
    const wrong100 = 100 * dw + (100 - q) * (vc - vb)
    if (100 * correct100 >= p.minimumGainBps * n && wrong100 <= 0) eligible.push(q)
  }
  return {
    observed: {n, deltaCorrect: dc, deltaWrong: dw, deltaUnresolved: -dc - dw, transitions},
    hypothetical: {
      cap: p.reviewLimitPerBlock, baselineReviews: vb, candidateReviews: vc,
      commonAccuracyPct: eligible,
      perfect: {deltaCorrect: dc + vc - vb, deltaWrong: dw},
      unknownQuality: {deltaCorrect: [dc - vb, dc + vc], deltaWrong: [dw - vb, dw + vc]},
    },
  }
}
