import { z } from 'zod'

const count = z.int().nonnegative()
const block = z.strictObject({
  id: z.string().trim().min(1),
  opportunities: count.positive(),
  priorOnly: count, contextualOnly: count, both: count, neither: count,
  reverted: count, held: count, extraCost: count.nullable(),
})
const panel = z.strictObject({
  roster: z.array(z.string().trim().min(1)).min(1),
  blocks: z.array(block),
  correctValue: count.positive(), wrongLoss: count.positive(),
})
export type ChallengePanel = z.input<typeof panel>

function integer(n: number) {
  if (!Number.isSafeInteger(n)) throw new Error('Challenge accounting overflow')
  return n
}

/** Sharp bounds given only within-block candidate correctness and action totals.
 * The host attests the full roster. Non-challenges retain the contextual answer.
 * Both candidates must be present on challenges. A hold has zero terminal value.
 * This is accounting, not a confidence interval or a release decision. */
export function boundChallengeUtility(input: ChallengePanel) {
  const {roster, blocks, correctValue, wrongLoss} = panel.parse(input)
  const due = new Set(roster)
  if (due.size !== roster.length) throw new Error('Repeated roster entry')
  let opportunities = 0, challenged = 0, lower = 0, upper = 0
  let cost: number | null = 0
  for (const b of blocks) {
    if (!due.delete(b.id)) throw new Error('Unexpected or duplicate block')
    const n = integer(b.priorOnly + b.contextualOnly + b.both + b.neither)
    if (n > b.opportunities || b.held + b.reverted > n) throw new Error('Infeasible action counts')
    opportunities = integer(opportunities + b.opportunities)
    challenged = integer(challenged + n)
    cost = b.extraCost === null || cost === null ? null : integer(cost + b.extraCost)

    function endpoint(max: boolean) {
      // Allocate reversals first. On a tie preserve the more valuable holds.
      const order = max
        ? ['priorOnly','both','neither','contextualOnly'] as const
        : ['contextualOnly','neither','both','priorOnly'] as const
      const left = { ...b }
      let demand = b.reverted
      for (const key of order) {
        const take = Math.min(demand, left[key])
        left[key] -= take
        demand -= take
      }
      const heldCorrect = max ? Math.max(0, b.held - left.priorOnly - left.neither)
        : Math.min(b.held, left.contextualOnly + left.both)
      const fixes = b.priorOnly - left.priorOnly
      const losses = b.contextualOnly - left.contextualOnly
      const rightDelta = fixes - losses - heldCorrect
      const wrongDelta = -rightDelta - b.held
      return integer(integer(correctValue * rightDelta) - integer(wrongLoss * wrongDelta))
    }
    lower = integer(lower + endpoint(false))
    upper = integer(upper + endpoint(true))
  }
  if (due.size) throw new Error('Incomplete roster')
  return {
    opportunities, challenged, gross: { lower, upper }, cost,
    net: cost === null ? null : { lower: integer(lower - cost), upper: integer(upper - cost) },
  }
}
