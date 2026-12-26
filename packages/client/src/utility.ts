/** Advisory gate for an existing, prefiltered candidate. Values and costs use
 * one common unit specified by the receiver. The leave-one-block-out check
 * measures sensitivity, not statistical significance or release authorization.
 */
export interface TransferBlock {
  blockId: string
  corrected: number
  regressed: number
  extraCost: number
  hardFailure: boolean
}

export function assessTransferUtility(
  blocks: readonly TransferBlock[],
  values: { correction: number; regression: number },
) {
  if (!Number.isFinite(values.correction) || !Number.isFinite(values.regression)
    || values.correction <= 0 || values.regression <= 0) throw new Error('Invalid unit values')
  const seen = new Set<string>()
  const nets = blocks.map(b => {
    if (!b.blockId || seen.has(b.blockId)) throw new Error('Ambiguous block')
    seen.add(b.blockId)
    if (!Number.isSafeInteger(b.corrected) || !Number.isSafeInteger(b.regressed)
      || b.corrected < 0 || b.regressed < 0 || !Number.isFinite(b.extraCost) || b.extraCost < 0
      || typeof b.hardFailure !== 'boolean') throw new Error('Invalid paired observations')
    return b.corrected * values.correction - b.regressed * values.regression - b.extraCost
  })
  const net = nets.reduce((a,b)=>a+b,0)
  if (!Number.isFinite(net)) throw new Error('Utility overflow')
  const worstLeaveOneOut = nets.length < 2 ? null : net - nets.reduce((a,b)=>Math.max(a,b))
  const decision: 'rollback' | 'eligible' | 'shadow' = blocks.some(b => b.hardFailure) || net < 0
    ? 'rollback' : net > 0 && worstLeaveOneOut !== null && worstLeaveOneOut > 0 ? 'eligible' : 'shadow'
  return {decision, net, worstLeaveOneOut}
}
