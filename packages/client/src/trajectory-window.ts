import { z } from 'zod'

const index = z.int().nonnegative().max(1_000_000)
const source = z.strictObject({ source:index, domain:index, wins:index, attempts:index.positive() })
const entry = z.strictObject({
  source:index, trial:index, task:index, domain:index,
  normal:z.boolean(), toolError:z.boolean(),
  actions:z.array(index).max(4096),
})
const schema = z.strictObject({
  task:index, domain:index, receiver:index,
  history:z.array(source).min(1).max(3),
  rows:z.array(entry).length(4),
})
export type TrajectoryWindow = z.input<typeof schema>

function ticks(n:number, d:number) {
  return Math.floor((2*n*1_000_000+d)/(2*d))
}

function agreement(a:Set<number>, b:Set<number>) {
  let overlap = 0
  for (const item of a) if (b.has(item)) overlap++
  const union = a.size+b.size-overlap
  return union ? ticks(overlap,union) : 1_000_000
}

/** Select indices in one authorized offline window. Action IDs are opaque and
 * scoped to this task. The host must verify provenance and the calibration split.
 * A selected trace is an archival observation, never an executable instruction. */
export function rankTrajectoryWindow(raw:TrajectoryWindow) {
  const { task, domain, receiver, history, rows } = schema.parse(raw)
  const weights = new Map<number,number>()
  for (const h of history) {
    if (h.domain!==domain || weights.has(h.source) || h.wins>h.attempts)
      throw new Error('Invalid source history')
    weights.set(h.source,ticks(h.wins+2,h.attempts+4))
  }
  const seen = new Set<string>()
  const actions = rows.map(r=>{
    const id = r.source+'/'+r.trial
    if (r.task!==task || r.domain!==domain || !weights.has(r.source) || seen.has(id))
      throw new Error('Invalid trajectory binding')
    seen.add(id)
    return new Set(r.actions)
  })
  const local = rows.filter(r=>r.source===receiver).length
  const sources = new Set(rows.map(r=>r.source)).size
  if (weights.size!==sources || !((local===4 && sources===1) || (local===2 && sources===3)))
    throw new Error('Expected four local trials or two local trials and two distinct peers')
  const localActions = new Set(rows.flatMap(r=>r.source===receiver ? r.actions : []))
  const ranking = rows.map((r,i)=>{
    const similarity = actions.reduce((v,s,j)=>i===j ? v : v+agreement(actions[i]!,s),0)
    return { index:i, source:r.source, trial:r.trial, local:r.source===receiver,
      status:2*Number(r.normal)+Number(!r.toolError), similarity,
      calibrated:similarity+3*weights.get(r.source)! }
  })
  function pick(localOnly:boolean, score:'similarity'|'calibrated') {
    return ranking.filter(x=>!localOnly || x.local)
      .sort((a,b)=>b.status-a.status || b[score]-a[score] ||
        Number(b.local)-Number(a.local) || a.source-b.source || a.trial-b.trial)[0]!.index
  }
  const selected = pick(false,'calibrated')
  return Object.freeze({
    selected, restricted:pick(true,'calibrated'), fixed:pick(false,'similarity'),
    peer:rows[selected]!.source!==receiver,
    novel:rows[selected]!.actions.some(id=>!localActions.has(id)),
  })
}
