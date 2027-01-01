import { z } from 'zod'
import { canonicalJson, sha256, type Digest } from '@aen/protocol'

const id = z.string().regex(/^sha256:[a-f0-9]{64}$/)
const calls = z.array(z.strictObject({
  invocation: id,
  kind: z.enum(['read', 'change', 'unknown']),
})).max(4096)

export type AdviceCalls = z.input<typeof calls>

/** Trusted host projection. Each invocation binds the tool and full arguments.
 * Reads still require authorization. No call is executed or returned here. */
export function compareActionEffects(prior: AdviceCalls, proposed: AdviceCalls) {
  const a = calls.parse(prior), b = calls.parse(proposed)
  const kinds = new Map<string,string>()
  for (const {invocation,kind} of [...a,...b]) {
    if (kind === 'unknown' || (kinds.has(invocation) && kinds.get(invocation) !== kind))
      return 'unknown' as const
    kinds.set(invocation,kind)
  }
  const changes = (xs: AdviceCalls) => xs.filter(x => x.kind === 'change').map(x => x.invocation)
  const left = changes(a), right = changes(b)
  return left.length === right.length && left.every((v,i) => right[i] === v)
    ? 'same' as const : 'changed' as const
}

/** Commit even the filtered reads. Changing state, catalog or any call
 * invalidates the binding regardless of effect equality. */
export function advicePlanDigest(catalog: Digest, state: Digest, plan: AdviceCalls): Digest {
  return sha256(canonicalJson(['aen.local.advice-plan.v1', id.parse(catalog), id.parse(state), calls.parse(plan)]))
}
