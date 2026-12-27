import { randomUUID } from 'node:crypto'
import { noteKeyForRevision } from '@aen/local-store'
import { canonicalJson, sha256, type Digest, type ExperienceRevision, type SearchRequest } from '@aen/protocol'
import { z } from 'zod'

// Compare the declared check itself, not incidental words in a title or strategy.
// A match permits verification only. Preserve operators, values and units.
export function coversAcceptance(required: readonly string[] = [], checks: readonly string[]) {
  if (!required.length) return true
  const criterion = (s: string) => s.normalize('NFC').trim().replace(/\s+/gu, ' ').replace(/\s*=\s*/gu, '=')
  const known = new Set<string>()
  for (const check of checks) {
    const text = criterion(check)
    known.add(text)
    // Only strip the learner's template from the stored description. A host's
    // own check name can itself start with "Verify" or "核验".
    known.add(text.replace(/^(?:核验\s*|verify\s+)/iu, ''))
  }
  return required.map(criterion).every(trait => trait.length > 0 && known.has(trait))
}

export const retrySchema = z.strictObject({
  token: z.uuid(),
  checksByDigest: z.record(z.string().regex(/^sha256:[0-9a-f]{64}$/), z.strictObject({
    localChecks: z.enum(['passed', 'failed']),
    failedTraits: z.array(z.string().min(1)).min(1).max(30).optional(),
  })).refine(checks => Object.keys(checks).length >= 1 && Object.keys(checks).length <= 3),
})

type Retry = z.infer<typeof retrySchema>

// Like the peer read scope, only the immediately preceding task may be resumed.
// Retain no task text. A retry is consumed synchronously before any network I/O.
export class LocalAttempt {
  #last: { token: string, scope: Digest, strategies: Map<string, Digest>, budget: number, maxCards: number } | undefined

  start(request: SearchRequest, intent: string | undefined, budget: number, retry?: Retry) {
    // The MCP server supplies a fresh observation timestamp on each request.
    const { context, limit, responseBudget, ...task } = request
    const model = context?.model && { ...context.model, observedAt: undefined }
    // A host can reduce its remaining slots without changing task identity.
    const maxCards = Math.min(limit ?? 3, responseBudget?.maxCards ?? 3)
    const scope = sha256(canonicalJson({ ...task, context: { ...context, model }, intent,
      responseBudget: { ...responseBudget, maxCards: undefined } }))
    const previous = this.#last
    this.#last = undefined
    const failed = new Set<Digest>()
    const passed = new Set<string>()
    if (retry) {
      if (!previous || previous.token !== retry.token || previous.scope !== scope) {
        throw new Error('Retry requires the preceding local result and unchanged task scope')
      }
      if (maxCards > previous.maxCards) throw new Error('Retry cannot increase the card budget')
      budget = Math.min(budget, previous.budget)
      for (const [digest, check] of Object.entries(retry.checksByDigest)) {
        const key = previous.strategies.get(digest)
        if (!key) throw new Error('Check must refer to a returned local revision')
        if (check.failedTraits && (check.localChecks !== 'failed' ||
            check.failedTraits.some(trait => !request.task?.outputTraits?.includes(trait)))) {
          throw new Error('Failed traits must refer to the original acceptance criteria')
        }
        if (check.localChecks === 'failed') failed.add(key)
        else passed.add(digest)
      }
      // Passing a local check never opens a peer lookup, even if the author
      // withdrew the note between the first search and this follow-up.
      if (passed.size) budget = 0
    }
    const strategies = new Map<string, Digest>()
    return {
      budget, failed, passed, maxCards,
      // A miss alone says nothing about the need for help. Keep permission,
      // task-local demand and the remaining budget independent and observable.
      peerDecision(hasLocal: boolean, allowed: boolean, need?: boolean) {
        if (passed.size) return { lookup: false, reason: 'local_passed' } as const
        if (hasLocal) return { lookup: false, reason: 'local_match' } as const
        if (!allowed) return { lookup: false, reason: 'not_allowed' } as const
        if (!budget) return { lookup: false, reason: 'no_budget' } as const
        if (!request.query) return { lookup: false, reason: 'missing_query' } as const
        if (need === false) return { lookup: false, reason: 'suppressed' } as const
        if (need) return { lookup: true, reason: 'requested' } as const
        if (failed.size) return { lookup: true, reason: 'failed_check' } as const
        if (request.task?.outputTraits?.length) return { lookup: true, reason: 'unmet_checks' } as const
        return { lookup: false, reason: 'no_need' } as const
      },
      eligible(note: ExperienceRevision) {
        const key = noteKeyForRevision(note)
        if (failed.has(key) || !coversAcceptance(request.task?.outputTraits,
          note.recipe?.checkpoints.filter(c => c.required).map(c => c.description) ?? [])) return false
        strategies.set(note.digest, key)
        return true
      },
      remember: (digests: Digest[]) => {
        if (retry || !digests.length) return {}
        const token = randomUUID()
        this.#last = { token, scope, budget, maxCards, strategies: new Map(digests.map(d => [d, strategies.get(d)!])) }
        return { retryToken: token }
      },
    }
  }
}
