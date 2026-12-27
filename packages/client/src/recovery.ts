import { assessLinkedTransferUtility } from './utility.js'

/** Outcomes on the same independently checked task with one extra attempt per arm.
 * Include all shared upstream IDs. The caller authenticates results and partitions
 * history by comparable evaluator, task scope, model and command/time limits. */
export interface RecoveryObservation {
  taskId: string
  exposures: readonly string[]
  firstPassed: boolean
  independentPassed: boolean
  privatePassed: boolean
  sharedPassed: boolean
  privateExtraCost: number
  sharedExtraCost: number
}

/** Advisory only. A recommendation never authorizes a read or a peer request.
 * A first-pass success does not create a new recovery opportunity. */
export function assessReadOnlyRecovery(
  history: readonly RecoveryObservation[],
  values: { correction: number; regression: number },
) {
  const seen = new Set<string>()
  for (const r of history) {
    if (typeof r.taskId !== 'string' || !r.taskId.trim() || r.taskId.trim() !== r.taskId || seen.has(r.taskId) ||
        ![r.firstPassed,r.independentPassed,r.privatePassed,r.sharedPassed].every(v => typeof v === 'boolean') ||
        ![r.privateExtraCost,r.sharedExtraCost].every(n => Number.isFinite(n) && n >= 0) ||
        !Array.isArray(r.exposures) || r.exposures.some(e => typeof e !== 'string' || !e.trim() || e.trim() !== e))
      throw new Error('Invalid paired recovery history')
    seen.add(r.taskId)
  }
  const missed = history.filter(r => !r.firstPassed)
  function contrast(shared: boolean) {
    // Keep zero-weight successes in the overlap graph so they can link blocks.
    return assessLinkedTransferUtility(history.map(r => {
      const before = shared ? r.privatePassed : r.independentPassed
      const after = shared ? r.sharedPassed : r.privatePassed
      return { blockId:r.taskId, exposures:r.exposures, hardFailure:false,
        corrected:Number(!r.firstPassed && after && !before), regressed:Number(!r.firstPassed && before && !after),
        extraCost:r.firstPassed ? 0 : shared ? r.sharedExtraCost : r.privateExtraCost }
    }), values)
  }
  const local = contrast(false)
  const peer = contrast(true)
  const mode = local.decision !== 'eligible' ? 'independent'
    : peer.decision === 'eligible' ? 'private_and_peer' : 'private'
  return { mode, opportunities:missed.length, local, peer } as const
}

/** Three independently evaluated attempts on the same read-only task. The
 * method card uses the same presentation as the private card, with generic
 * guidance in place of the private strategy. Costs use the receiver's units. */
export interface PrivateComparison {
  taskId: string
  exposures: readonly string[]
  genericPassed: boolean
  methodCardPassed: boolean
  privatePassed: boolean
  extraCostOverGeneric: number
  extraCostOverMethodCard: number
  hardFailure: boolean
}

/** Optional advice for deciding whether to show a prefiltered private card.
 * Include complete triples only from a preselected cohort with common budgets.
 * Group repeated templates and upstream sources. No reads or approvals. */
export function assessPrivateIncrement(
  history: readonly PrivateComparison[],
  values: { correction: number; regression: number },
) {
  for (const r of history) {
    if (typeof r.taskId !== 'string' || !r.taskId.trim() || r.taskId.trim() !== r.taskId ||
        ![r.genericPassed,r.methodCardPassed,r.privatePassed].every(v => typeof v === 'boolean')) {
      throw new Error('Expected complete generic, method card and private outcomes')
    }
  }
  function contrast(methodCard: boolean) {
    return assessLinkedTransferUtility(history.map(r => {
      const before = methodCard ? r.methodCardPassed : r.genericPassed
      return { blockId: r.taskId, exposures: r.exposures, hardFailure: r.hardFailure,
        corrected: Number(!before && r.privatePassed), regressed: Number(before && !r.privatePassed),
        extraCost: methodCard ? r.extraCostOverMethodCard : r.extraCostOverGeneric }
    }), values)
  }
  const generic = contrast(false)
  const methodCard = contrast(true)
  const decisions = [generic.decision, methodCard.decision]
  const decision = decisions.includes('rollback') ? 'rollback'
    : decisions.every(d => d === 'eligible') ? 'eligible' : 'shadow'
  return { decision, generic, methodCard } as const
}
