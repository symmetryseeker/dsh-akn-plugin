import { z } from 'zod'

const digest = z.string().regex(/^sha256:[0-9a-f]{64}$/)
const slot = z.int().min(0).max(4)
const weight = z.int().min(0).max(1_000_000_000)
const tier = z.union([z.literal(0), z.literal(1)])
const profile = z.strictObject({ origin: digest, weights: z.tuple([weight, weight]) })
const config = z.strictObject({
  // Host pins the task, receiver, unique sources, revisions and policy to one generation.
  scope: digest, receiver: slot, localTier: tier, options: z.int().min(2).max(10),
  roster: z.array(profile).length(5).refine(xs => new Set(xs.map(x => x.origin)).size === 5),
  margin: weight, limit: slot, fullAudit: z.boolean(), order: z.enum(['max_weight', 'roster']),
})
const reply = z.strictObject({
  scope: digest, slot, tier,
  // Reference an already read slot, or declare a newly seen answer. Never send
  // an option number assigned from the full (partially unread) ballot.
  sameAs: slot.nullable(),
})
type Tally = { reference: number; score: number; first: number }
export type WeightedReviewPlan = z.input<typeof config>
export type WeightedReviewReply = z.input<typeof reply>
export type WeightedReviewStep =
  | { kind: 'read'; slot: number }
  | { kind: 'decided'; reference: number }
  | { kind: 'defer'; reason: 'scope' | 'budget' }

// The local group is always first in this array. Resolve other ties by original
// model position, including zero-weight supporters, never by arrival order.
function winner(groups: Tally[], margin: number) {
  let top = groups[0]!
  for (const g of groups) {
    if (g.score > top.score || (g.score === top.score && g.first < top.first)) top = g
  }
  return top.score <= groups[0]!.score + margin ? groups[0]!.reference : top.reference
}

/** Trusted, offline, single-use selector for five previously authorized ballots.
 * The caller supplies a fresh active scope on each step. No I/O or access grant.
 * A missing answer cannot silently become a zero-weight ballot. */
export class CertifiedWeightedReview {
  readonly #plan: WeightedReviewPlan
  readonly #groups: Tally[]
  readonly #seen = new Map<number, Tally>()
  readonly #remaining: number[]
  #pending: number | undefined
  #closed = false

  constructor(plan: WeightedReviewPlan) {
    this.#plan = config.parse(plan)
    const { roster, receiver, localTier, order } = this.#plan
    const local = { reference: receiver, score: roster[receiver]!.weights[localTier], first: receiver }
    this.#groups = [local]
    this.#seen.set(receiver, local)
    this.#remaining = roster.map((_, i) => i).filter(i => i !== receiver)
    if (order === 'max_weight') this.#remaining.sort((i, j) => this.#max(j) - this.#max(i) || i - j)
  }

  #max(i: number) { return Math.max(...this.#plan.roster[i]!.weights) }

  #certified(): number | undefined {
    const { margin, options, fullAudit } = this.#plan
    if (!this.#remaining.length) return winner(this.#groups, margin)
    if (fullAudit) return undefined
    // Extreme completions: every unread voter gives its largest possible
    // weight to the same rival (including one unseen answer if still possible).
    // If any completion can change the winner, one of these witnesses can.
    const budget = this.#remaining.reduce((n, i) => n + this.#max(i), 0)
    const first = Math.min(...this.#remaining)
    const choices = this.#groups.slice()
    if (choices.length < options) choices.push({ reference: -1, score: 0, first })
    let agreed: number | undefined
    for (const target of choices) {
      const trial = this.#groups.map(g => g === target
        ? { ...g, score: g.score + budget, first: Math.min(first, g.first) } : g)
      if (target.reference < 0) trial.push({ ...target, score: budget })
      const result = winner(trial, margin)
      if (result < 0 || (agreed !== undefined && result !== agreed)) return undefined
      agreed = result
    }
    return agreed
  }

  step(activeScope: string | null, input?: WeightedReviewReply): WeightedReviewStep {
    if (this.#closed) throw new Error('Review closed')
    // Close on invalid input, cancellation, terminal decision or exhaustion.
    this.#closed = true
    const { scope, roster, options, limit } = this.#plan
    if (activeScope !== scope) return { kind: 'defer', reason: 'scope' }
    if (this.#pending !== undefined) {
      const row = reply.parse(input)
      if (row.scope !== scope || row.slot !== this.#pending) throw new Error('Unexpected review receipt')
      const group = row.sameAs === null ? { reference: row.slot, first: row.slot, score: 0 } : this.#seen.get(row.sameAs)
      if (!group) throw new Error('Reference to unread ballot')
      if (row.sameAs === null) {
        if (this.#groups.length >= options) throw new Error('Too many distinct answers')
        this.#groups.push(group)
      }
      group.first = Math.min(group.first, row.slot)
      group.score += roster[row.slot]!.weights[row.tier]
      this.#seen.set(row.slot, group)
    } else if (input !== undefined) throw new Error('Unsolicited review receipt')

    const reference = this.#certified()
    if (reference !== undefined) return { kind: 'decided', reference }
    if (this.#seen.size - 1 >= limit) return { kind: 'defer', reason: 'budget' }
    this.#pending = this.#remaining.shift()!
    this.#closed = false
    return { kind: 'read', slot: this.#pending }
  }
}
