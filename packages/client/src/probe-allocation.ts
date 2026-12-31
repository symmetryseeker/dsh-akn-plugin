import { z } from 'zod'

const edge = z.string().regex(/^sha256:[0-9a-f]{64}$/)
const index = z.int().nonnegative()
const cell = index.max(15)
const prior = z.array(z.strictObject({
  n: index, corrected: index, regressed: index,
}).refine(v => v.corrected + v.regressed <= v.n)).length(16)
const packet = z.strictObject({
  edge, batch: index,
  // Slot zero is an externally randomized common probe, never a target candidate.
  cells: z.tuple([cell, cell, cell, cell]),
  receipt: z.strictObject({
    edge, batch: index, slot: z.literal(0), change: z.enum(['corrected', 'regressed', 'neutral']),
  }).nullable(),
})
type Counts = z.infer<typeof prior>[number]

// Compare (2G - 3L) / (n + 8) exactly. The two policies spend the same
// number of messages. Ties retain the first slot in the external permutation.
function target(table: Counts[], cells: number[]) {
  const value = (row: Counts) => 2n * BigInt(row.corrected) - 3n * BigInt(row.regressed)
  let best = 1
  for (const i of [2, 3]) {
    const a = table[cells[i]!]!, b = table[cells[best]!]!
    if (value(a) * (BigInt(b.n) + 8n) > value(b) * (BigInt(a.n) + 8n)) best = i
  }
  return best
}

/** Offline paired ablation only. Start one instance per approved, immutable
 * receiver/source/context/revision edge. The trusted simulator supplies a
 * permutation and the exact probe due two batches later. No live dispatch. */
export class PairedProbeAllocation {
  readonly #edge: string
  readonly #fixed: Counts[]
  readonly #adaptive: Counts[]
  readonly #pending: number[] = []
  #next = 0

  constructor(edgeDigest: string, calibration: z.input<typeof prior>) {
    this.#edge = edge.parse(edgeDigest)
    this.#fixed = prior.parse(calibration)
    this.#adaptive = structuredClone(this.#fixed)
  }

  allocate(input: z.input<typeof packet>) {
    const row = packet.parse(input)
    const { cells, receipt } = row
    if (row.edge !== this.#edge || row.batch !== this.#next ||
        (this.#next < 2 ? receipt !== null : !receipt || receipt.edge !== this.#edge ||
          receipt.batch !== this.#next - 2)) throw new Error('Unexpected probe or edge')
    if (receipt) {
      const counts = this.#adaptive[this.#pending[0]!]!
      if (!Number.isSafeInteger(counts.n + 1)) throw new Error('Probe count overflow')
      counts.n++
      if (receipt.change !== 'neutral') counts[receipt.change]++
      this.#pending.shift()
    }
    this.#pending.push(cells[0])
    this.#next++
    return { probe: 0, fixed: target(this.#fixed, cells), adaptive: target(this.#adaptive, cells) } as const
  }
}
