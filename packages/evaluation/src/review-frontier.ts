import { z } from 'zod'

const count = z.int().nonnegative()
const name = z.string().trim().min(1)
const arm = z.strictObject({ id:name, gains:count, losses:count, reviews:count })
const design = z.strictObject({
  opportunities:count.positive(), roster:z.array(name).min(1),
  candidate:arm, controls:z.array(arm).min(1), benefit:count.positive(), perReview:count,
})
export type ReviewFrontier = z.input<typeof design>
type Limit = { n:bigint, d:bigint, source:string | null }

function greater(a:Limit,b:Limit) {
  return a.n*b.d > b.n*a.d
}

function fraction({n,d,source}:Limit) {
  let a = n<0n ? -n : n, b = d
  while (b) [a,b] = [b,a%b]
  return { numerator:String(n/a), denominator:String(d/a), source }
}

/** Strict intersection of affine utility comparisons for a positive harm/benefit
 * ratio. The caller attests pairing and a common reference for every transition.
 * Only per-review costs differ. This describes counts, not population effects. */
export function assessReviewFrontier(input:ReviewFrontier) {
  const {opportunities, roster, candidate, controls, benefit, perReview} = design.parse(input)
  const due = new Set(roster)
  if (due.size!==roster.length || due.has(candidate.id)) throw new Error('Invalid control roster')
  let maxGains = 0, maxLosses = 0
  for (const a of [candidate,...controls]) {
    maxGains = Math.max(a.gains,maxGains)
    maxLosses = Math.max(a.losses,maxLosses)
    if (a.reviews>opportunities) throw new Error('Too many reviews')
  }
  // Even different policies must fit the same correct and incorrect reference slots.
  if (maxGains>opportunities-maxLosses) throw new Error('Incompatible paired totals')
  const value = BigInt(benefit)
  let lower:Limit = {n:0n,d:1n,source:null}
  let upper:Limit | null = null
  const blocked:string[] = []
  for (const a of controls) {
    if (!due.delete(a.id)) throw new Error('Unknown or duplicate control')
    const n = value*BigInt(candidate.gains-a.gains)-BigInt(perReview)*BigInt(candidate.reviews-a.reviews)
    const d = value*BigInt(candidate.losses-a.losses)
    // At a given ratio r the candidate must satisfy n - d*r > 0.
    if (d===0n) {
      if (n<=0n) blocked.push(a.id)
    } else if (d>0n) {
      const limit = {n,d,source:a.id}
      if (!upper || greater(upper,limit)) upper = limit
    } else {
      const limit = {n:-n,d:-d,source:a.id}
      if (greater(limit,lower)) lower = limit
    }
  }
  if (due.size) throw new Error('Missing control')
  return {
    possible:blocked.length===0 && (!upper || greater(upper,lower)),
    lowerExclusive:fraction(lower), upperExclusive:upper ? fraction(upper) : null,
    tiedSlopeBlockers:blocked,
  }
}
