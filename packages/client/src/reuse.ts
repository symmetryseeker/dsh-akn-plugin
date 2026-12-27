import { validateApiPayload, type ExperienceCard } from '@aen/protocol'
import { z } from 'zod'

const checksSchema = z.strictObject({
  localChecks: z.enum(['passed', 'failed', 'unknown']).optional(),
  failedTraits: z.array(z.string().min(1)).min(1).max(30).optional(),
  needsAdaptation: z.boolean().optional(),
  adverse: z.boolean().optional(),
}).refine(checks => !checks.failedTraits || checks.localChecks === 'failed',
  'Failed acceptance traits require a failed local check')
export type ReuseChecks = z.infer<typeof checksSchema>

export interface ReuseDecision {
  decision: 'adopt' | 'adapt' | 'verify' | 'reject' | 'abstain'
  reasonCodes: string[]
}

/** Advice for a prefiltered card. A recommendation is neither execution permission
 * nor a receipt. Recording adoption still requires a matching host injection. */
export function decideReuse(card: ExperienceCard | undefined, checks: ReuseChecks = {}): ReuseDecision {
  const { localChecks, needsAdaptation, adverse } = checksSchema.parse(checks)
  if (card === undefined) return { decision: 'abstain', reasonCodes: ['NO_CANDIDATE'] }
  if (!validateApiPayload('experience_card', card).ok) throw new Error('Invalid ExperienceCard')

  const vetoes: string[] = []
  if (card.compatibility === 'incompatible') vetoes.push('INCOMPATIBLE')
  if (card.contestedClaimIds?.length) vetoes.push('CONTESTED_CLAIM')
  if (adverse || card.safetyLabels.includes('local-rollback-or-harm')) vetoes.push('ADVERSE_FEEDBACK')
  if (localChecks === 'failed') vetoes.push('LOCAL_CHECKS_FAILED')
  if (vetoes.length) return { decision: 'reject', reasonCodes: vetoes }

  if (card.safetyLabels.includes('local-retest-required')) {
    return { decision: 'abstain', reasonCodes: ['LOCAL_RETEST_REQUIRED'] }
  }
  if (card.compatibility === 'unknown') return { decision: 'abstain', reasonCodes: ['UNKNOWN_COMPATIBILITY'] }

  const pending: string[] = []
  if (card.maxEvidenceLevel === 'H0' || card.maxEvidenceLevel === 'H1' || card.safetyLabels.includes('unverified')) {
    pending.push('INSUFFICIENT_EVIDENCE')
  }
  if ((card.metricSummary?.negativeTransferRate ?? 0) > 0) pending.push('NEGATIVE_TRANSFER_REPORTED')
  if (pending.length) return { decision: 'verify', reasonCodes: pending }
  if (needsAdaptation) return { decision: 'adapt', reasonCodes: ['ADAPT_AND_RECHECK'] }
  if (localChecks !== 'passed') return { decision: 'verify', reasonCodes: ['LOCAL_CHECKS_REQUIRED'] }
  return { decision: 'adopt', reasonCodes: ['COMPATIBLE', 'LOCAL_CHECKS_PASSED'] }
}

const outcomeSchema = z.strictObject({
  runId: z.string().min(1).refine(id => id.trim() === id),
  before: z.boolean().nullish(),
  after: z.boolean().nullish(),
  extraCost: z.number().nonnegative().nullish(),
  rolledBack: z.boolean().nullish(),
})
export type ReuseOutcome = z.infer<typeof outcomeSchema>

/** One host-reported task run per row, including runs with missing measurements.
 * Extra costs share one caller-defined unit. Rollbacks and costs can be observed
 * without a complete acceptance pair. No outcome establishes adoption or causality. */
export function summarizeReuseOutcomes(rows: readonly ReuseOutcome[]) {
  if (!Array.isArray(rows)) throw new Error('Expected an array of reuse outcomes')
  const ids = new Set<string>()
  const result = {
    total: rows.length, paired: 0, unobserved: 0, corrected: 0, regressed: 0, unchangedPass: 0, unchangedFail: 0,
    rollbacks: 0, missingRollback: 0, observedCost: 0, missingCost: 0,
  }
  for (const row of rows) {
    const { runId, before, after, rolledBack, extraCost } = outcomeSchema.parse(row)
    if (ids.has(runId)) throw new Error('Duplicate reuse runId')
    ids.add(runId)
    if (before == null || after == null) result.unobserved++
    else {
      result.paired++
      if (before && after) result.unchangedPass++
      else if (before) result.regressed++
      else if (after) result.corrected++
      else result.unchangedFail++
    }
    if (rolledBack == null) result.missingRollback++
    else if (rolledBack) result.rollbacks++
    if (extraCost == null) result.missingCost++
    else result.observedCost += extraCost
  }
  if (!Number.isFinite(result.observedCost)) throw new Error('Reuse cost overflow')
  return result
}
