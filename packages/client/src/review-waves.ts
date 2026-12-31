import { CertifiedWeightedReview, type WeightedReviewPlan, type WeightedReviewReply,
  type WeightedReviewStep } from './weighted-review.js'

export type ReviewWave = Exclude<WeightedReviewStep, {kind: 'read'}> | { kind: 'read'; slots: number[] }

/** Local scheduling only. Each wave contains the longest prefix that every
 * legal completion needs in the fixed serial order. No ballot is fetched here.
 * The trusted adapter must recheck authorization and return a complete wave
 * in request order, using references to earlier slots only. */
export class CertifiedReviewWaves {
  readonly #plan: WeightedReviewPlan
  readonly #history: WeightedReviewReply[] = []
  #pending: number[] = []
  #closed = false

  constructor(plan: WeightedReviewPlan) {
    this.#plan = structuredClone(plan)
    // Validate the same roster, weight bounds and read limit as serial replay.
    new CertifiedWeightedReview(this.#plan)
  }

  #prefix() {
    const run = new CertifiedWeightedReview(this.#plan)
    const scope = this.#plan.scope
    let step = run.step(scope)
    for (const r of this.#history) step = run.step(scope, r)
    return {run, step}
  }

  // A shortest possible path to a decision has a witness: put maximum
  // weight on its eventual winner at every future slot. Hypothetical votes
  // exist only in this private simulation and never enter the real prefix.
  #witness(target: number | null) {
    const {run, step} = this.#prefix()
    const slots: number[] = []
    const {scope, roster} = this.#plan
    let next = step
    while (next.kind === 'read') {
      const slot = next.slot
      slots.push(slot)
      const [a,b] = roster[slot]!.weights
      next = run.step(scope, {scope, slot, tier: b > a ? 1 : 0, sameAs: target})
      if (target === null) target = slot
    }
    return next.kind === 'decided' ? slots : undefined
  }

  step(activeScope: string | null, replies: readonly WeightedReviewReply[] = []): ReviewWave {
    if (this.#closed) throw new Error('Review wave closed')
    this.#closed = true
    if (activeScope !== this.#plan.scope) return {kind:'defer', reason:'scope'}
    if (!Array.isArray(replies) || replies.length !== this.#pending.length)
      throw new Error('Incomplete or unsolicited review wave')
    for (const [i, slot] of this.#pending.entries()) {
      const row = structuredClone(replies[i])
      if (!row || row.slot !== slot) throw new Error('Unexpected review slot')
      this.#history.push(row)
    }
    const {step} = this.#prefix()
    if (step.kind !== 'read') return step
    const targets: (number | null)[] = [this.#plan.receiver]
    for (const r of this.#history) if (r.sameAs === null) targets.push(r.slot)
    if (targets.length < this.#plan.options) targets.push(null)
    let best: number[] | undefined
    for (const target of targets) {
      const path = this.#witness(target)
      if (path && (!best || path.length < best.length)) best = path
    }
    if (!best) return {kind:'defer', reason:'budget'}
    this.#pending = best
    this.#closed = false
    return {kind:'read', slots:best.slice()}
  }
}
