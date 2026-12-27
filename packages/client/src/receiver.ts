/** Only previously authorized evidence belongs here. A failed or unknown
 * decision never grants permission to execute code or expand access. */
export type CheckResult = 'pass' | 'fail' | 'unknown'

export function inspectCandidate(applied: boolean | null, checks: readonly CheckResult[]): CheckResult {
  if (applied === null) return 'unknown'
  if (applied === false || checks.includes('fail')) return 'fail'
  return applied === true && checks.length > 0 && checks.every(x=>x==='pass') ? 'pass' : 'unknown'
}

/** Query only on observed failure. In particular an absent local report is
 * not a reason to ask a different party to replace a working answer. */
export function reviewCandidate(local: CheckResult, inspect: () => CheckResult) {
  if (local !== 'fail') return {requested:false, replace:false}
  return {requested:true, replace:inspect()==='pass'}
}

export interface PairedCounts {
  total: number
  gains: number
  losses: number
}

/** Shrink a sparse group towards the all-task prior. This is a ranking
 * score for a fixed roster, not a calibrated probability of correctness. */
export function transferScore(group: PairedCounts, all: PairedCounts, weight: number, loss: number) {
  for (const x of [group,all]) {
    if (![x.total,x.gains,x.losses].every(n=>Number.isSafeInteger(n)&&n>=0) ||
        x.gains+x.losses>x.total) throw new Error('Invalid paired outcomes')
  }
  if (all.total===0 || group.gains>all.gains || group.losses>all.losses ||
      group.total-group.gains-group.losses>all.total-all.gains-all.losses ||
      !(weight>0 && loss>0 && Number.isFinite(weight) && Number.isFinite(loss)))
    throw new Error('Invalid history or prior')
  const utility=(x:PairedCounts)=>x.gains-loss*x.losses
  const score=(utility(group)+weight*utility(all)/all.total)/(group.total+weight)
  if (!Number.isFinite(score)) throw new Error('Utility overflow')
  return score
}
