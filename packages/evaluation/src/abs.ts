import { ABS_GROUPS, canonicalJson } from '@aen/protocol'
export { ABS_GROUPS, ABS_KEY, ABS_PROFILES, absIssues, assertAbsIfDeclared, type AbsMetadata } from '@aen/protocol'

type Arm = keyof typeof ABS_GROUPS
export interface TransferRow {
  task: string
  family: string
  cell: string
  repeat: number
  arm: Arm
  success: boolean
  runId: string
  costUsd: number
  latencyMs: number
  injected: boolean
}

/** Pair before averaging, then weight each distinct task equally within a family and configuration. */
export function transferReport(rows: TransferRow[]) {
  const runs = new Set<string>()
  const pairs = new Map<string, Map<Arm,TransferRow>>()
  if (!Array.isArray(rows) || !rows.length) throw new Error('ABS requires observations')
  for (const row of rows) {
    if (!row || ![row.task,row.family,row.cell,row.runId].every(x => typeof x === 'string' && x.trim()) ||
      !Number.isSafeInteger(row.repeat) || row.repeat < 0 || !Object.hasOwn(ABS_GROUPS,row.arm) ||
      typeof row.success !== 'boolean' || typeof row.injected !== 'boolean' ||
      ![row.costUsd,row.latencyMs].every(n => Number.isFinite(n) && n >= 0) ||
      (row.arm === 'A' && row.injected)) throw new Error('Invalid ABS trial')
    const key = canonicalJson([row.family,row.cell,row.task,row.repeat])
    const pair = pairs.get(key) ?? new Map<Arm,TransferRow>()
    if (pair.has(row.arm) || runs.has(row.runId)) throw new Error('Duplicate run or arm')
    runs.add(row.runId)
    pair.set(row.arm,row)
    pairs.set(key,pair)
  }
  const comparisons = [['A','C'],['A','D'],['B','D'],['C','E'],['A','E']] as const
  const buckets = new Map<string, Map<string,number[][]>>()
  for (const arms of pairs.values()) {
    if (arms.size !== 5) throw new Error('Incomplete A-E pair. Retain misses and refusals.')
    for (const [base, arm] of comparisons) {
      const a = arms.get(base)!, b = arms.get(arm)!
      const key = canonicalJson({family:a.family,cell:a.cell,base,arm})
      const tasks = buckets.get(key) ?? new Map<string,number[][]>()
      const repeats = tasks.get(a.task) ?? []
      repeats.push([Number(!a.success && b.success),Number(a.success && !b.success),
        b.costUsd - a.costUsd,b.latencyMs - a.latencyMs, Number(b.injected), Number(a.success), Number(b.success), Number(a.injected)])
      tasks.set(a.task,repeats)
      buckets.set(key,tasks)
    }
  }
  return { descriptiveOnly: true, runs: runs.size, comparisons: [...buckets].map(([key,tasks]) => {
    const mean = (n: number) => [...tasks.values()].reduce((sum,rs) =>
      sum + rs.reduce((s,r) => s + r[n]!, 0) / rs.length, 0) / tasks.size
    const net = mean(0) - mean(1)
    // Paired task means lie in [-1,1]. Only distinct independent tasks increase precision.
    const width = Math.sqrt(2 * Math.log(40) / tasks.size)
    return { ...JSON.parse(key), tasks: tasks.size, positive: mean(0), negative: mean(1), net,
      baselineSuccess: mean(5), treatmentSuccess: mean(6), baselineInjectionRate: mean(7),
      net95IfIndependentTasks: [Math.max(-1,net-width),Math.min(1,net+width)],
      deltaCostUsd: mean(2), deltaLatencyMs: mean(3), injectionRate: mean(4) }
  }) }
}
