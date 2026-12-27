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

/** Supply every shared exposure in either arm (for example, scope-qualified
 * history or upstream IDs). An empty list explicitly declares an isolated
 * block. Residual dependence across components must still be reviewed. */
export interface LinkedTransferBlock extends TransferBlock {
  exposures: readonly string[]
}

/** Re-use the receiver's loss rule after merging transitive overlaps.
 * Each observation contributes once, even if it used several related cards.
 * This is a sensitivity check, not a test or permission to publish. */
export function assessLinkedTransferUtility(
  blocks: readonly LinkedTransferBlock[],
  values: Parameters<typeof assessTransferUtility>[1],
) {
  const ungrouped = assessTransferUtility(blocks, values)
  const parents = blocks.map((_, i) => i)
  function root(i: number): number {
    while (parents[i] !== i) {
      parents[i] = parents[parents[i]!]!
      i = parents[i]!
    }
    return i
  }
  const origin = new Map<string,number>()
  for (const [i, block] of blocks.entries()) {
    if (!Array.isArray(block.exposures)) throw new Error('Missing exposures')
    for (const key of block.exposures) {
      if (typeof key !== 'string' || !key || key.trim() !== key) throw new Error('Invalid exposure ID')
      const prior = origin.get(key)
      if (prior === undefined) origin.set(key, i)
      else parents[root(i)] = root(prior)
    }
  }
  const groups = new Map<number, TransferBlock & { members: string[] }>()
  for (const [i, b] of blocks.entries()) {
    const k = root(i)
    const group = groups.get(k) ?? {
      blockId: b.blockId, members: [] as string[], corrected: 0, regressed: 0, extraCost: 0, hardFailure: false,
    }
    group.members.push(b.blockId)
    group.corrected += b.corrected
    group.regressed += b.regressed
    group.extraCost += b.extraCost
    group.hardFailure ||= b.hardFailure
    groups.set(k, group)
  }
  const components = [...groups.values()]
  const grouped = assessTransferUtility(components, values)
  // Losing a single block and losing a connected group are separate risks.
  const decision: 'rollback' | 'eligible' | 'shadow' =
    grouped.decision === 'rollback' || ungrouped.decision === 'rollback' ? 'rollback' :
    grouped.decision === 'eligible' && ungrouped.decision === 'eligible' ? 'eligible' : 'shadow'
  return {decision, ungrouped, grouped, components}
}
