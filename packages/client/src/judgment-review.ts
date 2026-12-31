import { z } from 'zod'

const slot = z.int().min(0).max(4)
const ballots = z.strictObject({
  options: z.int().min(2).max(10),
  choices: z.tuple([slot, slot, slot, slot, slot]),
  strong: z.int().min(0).max(31),
}).refine(x => {
  let next = 0
  for (const p of x.choices) {
    if (p > next || p >= x.options) return false
    if (p === next) next++
  }
  return true
})
const label = z.int().min(-1).max(4)
const history = z.array(z.strictObject({ votes: ballots, outcome: label })).min(1)
const stamp = z.string().regex(/^sha256:[0-9a-f]{64}$/)
const packet = z.strictObject({
  scope: stamp, index: z.int().nonnegative(), votes: ballots,
  receipt: z.strictObject({ scope: stamp, index: z.int().nonnegative(), outcome: label }).nullable(),
})
type Votes = z.infer<typeof ballots>
type Count = { n: number; correct: number }
type Evidence = Map<string, Count>

function groups(v: Votes) {
  const masks: number[] = []
  v.choices.forEach((choice, i) => { masks[choice] = (masks[choice] ?? 0) | (1 << i) })
  const sizes = masks.map(m => m.toString(2).split('1').length - 1)
  return masks.map((mask, i) => {
    const rival = Math.max(0, ...sizes.filter((_, j) => i !== j))
    return [`size/${sizes[i]}/${rival}`, `panel/${mask}/${rival}`, `format/${mask}/${rival}/${mask & v.strong}`]
  })
}

function observe(table: Evidence, votes: Votes, outcome: number) {
  if (outcome !== -1 && !votes.choices.includes(outcome)) throw new Error('Unrepresented feedback')
  groups(votes).forEach((keys, i) => {
    for (const key of keys) {
      const count = table.get(key) ?? { n: 0, correct: 0 }
      count.n++
      count.correct += Number(i === outcome)
      table.set(key, count)
    }
  })
}

// Agreement sets are historical events, not independent replications.
// A strong flag describes extraction format, not model-reported confidence.
function reliability(table: Evidence, votes: Votes) {
  return groups(votes).map(keys => {
    let rate = 0.5
    keys.forEach((key, level) => {
      const prior = [2, 20, 12][level]!
      const r = table.get(key)
      if (r) rate = (r.correct + prior * rate) / (r.n + prior)
    })
    return Math.round(rate * 1e6)
  })
}

function choose(scores: number[], local: number, selective: boolean) {
  const best = Math.max(...scores)
  const own = scores[local]!
  if (best === own || (selective && (best < 200000 || 2 * best <= 3 * own + 2000))) return local
  return scores.indexOf(best)
}

/** Paired offline replay for five pre-authorized, distinct, pinned model families.
 * Choices are anonymous agreement groups in first-appearance order. Only the
 * trusted grader may supply delayed labels. No content delivery or live action. */
export class ShadowJudgmentReview {
  readonly #prior: Evidence = new Map()
  readonly #live: Evidence
  readonly #scope: string
  readonly #pending = new Map<number, Votes>()
  #next = 0

  constructor(scope: string, calibration: z.input<typeof history>) {
    this.#scope = stamp.parse(scope)
    for (const row of history.parse(calibration)) observe(this.#prior, row.votes, row.outcome)
    this.#live = structuredClone(this.#prior)
  }

  review(input: z.input<typeof packet>) {
    const { scope, index, votes, receipt } = packet.parse(input)
    const expected = index >= 8 && index % 4 === 0
    if (scope !== this.#scope || index !== this.#next ||
        (expected ? !receipt || receipt.scope !== scope || receipt.index !== index - 8 : receipt !== null))
      throw new Error('Unexpected review or delayed receipt')
    if (receipt) {
      const past = this.#pending.get(receipt.index)
      if (!past) throw new Error('Missing probe')
      observe(this.#live, past, receipt.outcome)
      this.#pending.delete(receipt.index)
    }
    const probe = index % 4 === 0
    if (probe) this.#pending.set(index, votes)
    this.#next++
    const frozen = reliability(this.#prior, votes)
    const learned = reliability(this.#live, votes)
    return {
      probe,
      frozen: votes.choices.map(local => choose(frozen, local, true)),
      unguarded: votes.choices.map(local => choose(learned, local, false)),
      adaptive: votes.choices.map(local => choose(learned, local, true)),
    }
  }
}
