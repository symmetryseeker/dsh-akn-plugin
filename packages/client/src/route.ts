/** Optional local pilot. Only compare already eligible strategies. No evidence promotion. */
export interface RouteTrial {
  taskId: string
  ok: boolean
  valid: boolean
  // A success on a case where the target action was possible, as opposed to a correct deferral.
  available: boolean
}

export interface RouteCandidate {
  id: string
  selection: readonly RouteTrial[]
  confirmation: readonly RouteTrial[]
}

export interface PairedChange {
  gain: number
  actionGain: number
  invalidDelta: number
}

function align(reference: readonly RouteTrial[], candidate: readonly RouteTrial[]): PairedChange {
  const map = new Map(candidate.map(x => [x.taskId, x]))
  if (!reference.length || candidate.length !== reference.length || map.size !== candidate.length) {
    throw new Error('Need complete paired observations')
  }
  let gain = 0, actionGain = 0, invalidDelta = 0
  for (const old of reference) {
    const row = map.get(old.taskId)
    if (!row || row.available !== old.available || (!row.valid && row.ok) || (!old.valid && old.ok)) {
      throw new Error('Inconsistent task or outcome')
    }
    const delta = Number(row.ok) - Number(old.ok)
    gain += delta
    if (row.available) actionGain += delta
    invalidDelta += Number(old.valid) - Number(row.valid)
    map.delete(old.taskId)
  }
  return { gain, actionGain, invalidDelta }
}

export function chooseValidatedRoute(
  baseline: RouteCandidate,
  candidates: readonly RouteCandidate[],
) {
  const ids = new Set([baseline.id, ...candidates.map(x => x.id)])
  if (ids.size !== candidates.length + 1 || ids.has('')) throw new Error('Ambiguous candidate identity')
  const tasks = [...baseline.selection, ...baseline.confirmation].map(x => x.taskId)
  if (new Set(tasks).size !== tasks.length || tasks.includes('')) throw new Error('Overlapping calibration tasks')
  for (const rows of [baseline.selection, baseline.confirmation]) {
    align(rows, rows)
    if (!rows.some(x => x.available) || !rows.some(x => !x.available)) throw new Error('Missing action or deferral cases')
  }
  const ranked = candidates.map(candidate => ({
    candidate, change: align(baseline.selection, candidate.selection),
  })).sort((a, b) => b.change.gain - a.change.gain || b.change.actionGain - a.change.actionGain ||
    a.change.invalidDelta - b.change.invalidDelta || a.candidate.id.localeCompare(b.candidate.id))
  // Only the preselected winner may advance. Never use confirmation results to pick a fallback.
  const winner = ranked.find(({ change }) => change.gain > 0 && change.invalidDelta <= 0)
  if (!winner) return { proposed: baseline.id, selected: baseline.id, reason: 'no_gain' as const }
  const proposed = winner.candidate.id
  const check = align(baseline.confirmation, winner.candidate.confirmation)
  const keep = check.gain >= 0 && check.actionGain >= 0 && check.invalidDelta <= 0
  return { proposed, selected: keep ? proposed : baseline.id, reason: keep ? 'confirmed' as const : 'rollback' as const,
    selection: winner.change, confirmation: check }
}
