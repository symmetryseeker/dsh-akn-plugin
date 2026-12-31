import { z } from 'zod'
import type { WeightedReviewReply } from './weighted-review.js'
import type { ReviewWave } from './review-waves.js'

const digest = z.string().regex(/^sha256:[0-9a-f]{64}$/)
const slot = z.int().min(0).max(4)
const weight = z.int().min(0).max(1_000_000_000)
const tier = z.union([z.literal(0),z.literal(1)])
const profile = z.strictObject({origin:digest,weights:z.tuple([weight,weight])})
const panel = z.strictObject({
  generation: digest, options:z.literal(2), order:z.enum(['max_weight','roster']), margin:weight,
  roster:z.array(profile).length(5).refine(xs => new Set(xs.map(x=>x.origin)).size===5),
})
const request = z.strictObject({
  generation:digest, scope:digest, receiver:slot, localTier:tier, limit:slot, fullAudit:z.boolean(),
})
const receipt = z.strictObject({scope:digest, slot, tier, sameAs:slot.nullable()})
export type BinaryPanel = z.input<typeof panel>
export type BinaryRequest = z.input<typeof request>

export interface BinaryReview {
  step(activeScope: string | null, replies?: readonly WeightedReviewReply[]): ReviewWave
}

// All sums are bounded by six times the single-weight limit. Positive lead
// favors the receiver. Equality at the protected threshold retains its answer.
function schedule(plan: BinaryPanel, receiver: number) {
  const order = plan.roster.map((_,i)=>i).filter(i=>i!==receiver)
  const upper = (i: number) => Math.max(...plan.roster[i]!.weights)
  if (plan.order === 'max_weight') order.sort((i,j)=>upper(j)-upper(i) || i-j)
  const suffix = [0,0,0,0,0]
  for (let i = 3; i >= 0; i--) suffix[i] = upper(order[i]!) + suffix[i+1]!
  return {order,suffix}
}

/** Trusted, local binary specialization of CertifiedReviewWaves. Share only
 * validated static bounds and slot order within a pinned policy generation.
 * Every request gets fresh ballot state and a host-controlled active scope.
 * Retire the handle before changing the roster, revision or authority. */
export function prepareBinaryReviews(input: BinaryPanel) {
  const plan = panel.parse(input)
  const layouts = plan.roster.map((_,i)=>schedule(plan,i))
  let active = true

  function start(raw: BinaryRequest): BinaryReview {
    const row = request.parse(raw)
    if (!active || row.generation !== plan.generation) throw new Error('Inactive binary panel')
    const {scope,receiver,fullAudit,limit,localTier} = row
    const {order,suffix} = layouts[receiver]!
    let lead = plan.margin + plan.roster[receiver]!.weights[localTier]
    let other: number | undefined
    let seen = 1 << receiver
    let opposition = 0
    let offset = 0, pending = 0
    let closed = false

    function step(activeScope: string | null, replies: readonly WeightedReviewReply[] = []): ReviewWave {
      if (closed) throw new Error('Binary review closed')
      closed = true
      if (!active || activeScope !== scope) return {kind:'defer',reason:'scope'}
      if (!Array.isArray(replies) || replies.length !== pending)
        throw new Error('Incomplete or unsolicited binary wave')
      for (let i = 0; i < pending; i++) {
        const r = receipt.parse(replies[i])
        if (r.scope !== scope || r.slot !== order[offset]) throw new Error('Unexpected binary receipt')
        if (r.sameAs === null) {
          if (other !== undefined) throw new Error('Third answer on binary panel')
          other = r.slot
        } else if (!(seen & (1 << r.sameAs))) throw new Error('Reference to unread ballot')
        const disagrees = r.sameAs === null || !!(opposition & (1 << r.sameAs))
        if (disagrees) opposition |= 1 << r.slot
        seen |= 1 << r.slot
        lead += (disagrees ? -1 : 1) * plan.roster[r.slot]!.weights[r.tier]
        offset++
      }
      if (!active) return {kind:'defer',reason:'scope'}
      const remaining = suffix[offset]!
      if (!fullAudit || offset === 4) {
        if (lead >= remaining) return {kind:'decided',reference:receiver}
        if (lead < -remaining) return {kind:'decided',reference:other!}
      }
      // At boundary k, all votes read since offset can move the lead by
      // at most remaining - suffix[k], and both extrema are attainable.
      let end = 4
      if (!fullAudit) {
        for (let k = offset+1; k < 4; k++) {
          const tail = suffix[k]!
          const swing = remaining - tail
          if (lead + swing >= tail || lead - swing < -tail) {
            end = k
            break
          }
        }
      }
      if (end > limit) return {kind:'defer',reason:'budget'}
      pending = end-offset
      closed = false
      return {kind:'read',slots:order.slice(offset,end)}
    }
    return Object.freeze({step})
  }

  return Object.freeze({start, retire() { active = false }})
}
