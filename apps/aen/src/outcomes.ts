import { summarizeReuseOutcomes } from '@aen/client'
import {
  validRollback, measurementSchema, readMeasurementHistory, type LocalEvidenceStore, type Measurement, type ReportEvent,
} from '@aen/local-store'
import { canonicalJson, sha256, type Digest } from '@aen/protocol'
import { z } from 'zod'

export { hasPriorInjection, measurementSchema, saveFeedback, withMeasurement, type Measurement } from '@aen/local-store'

// A preselected roster keeps misses and absent reports observable. These rows
// are local report inputs only. They never produce feedback or fake revisions.
function parseCohort(input: unknown) {
  const byReason = { not_searched: 0, no_match: 0, blocked: 0, unavailable: 0, withdrawn: 0 }
  const schema = z.strictObject({
    runIds: z.array(z.uuid()).min(1),
    withoutCard: z.array(measurementSchema.omit({ rolledBack: true }).extend({
      reason: z.enum(['not_searched', 'no_match', 'blocked', 'unavailable', 'withdrawn']),
    })).default([]),
  })
  const { runIds, withoutCard } = schema.parse(input)
  const ids = new Set(runIds.map(id => id.toLowerCase()))
  if (ids.size !== runIds.length) throw new Error('Duplicate cohort runId')
  const seen = new Set<string>()
  const noCard = withoutCard.map(({ reason, runId, ...values }) => {
    const id = runId.toLowerCase()
    if (!ids.has(id)) throw new Error('No-card outcome outside the cohort')
    if (seen.has(id)) throw new Error('Duplicate no-card runId')
    seen.add(id)
    byReason[reason]++
    return { ...values, runId: id, rolledBack: false }
  })
  return { ids, noCard, byReason }
}

function coverageOnly({ before, after, ...coverage }: Measurement) {
  return coverage
}

function summarizeRuns(runs: Iterable<ReportEvent[]>, conflicts: Set<Digest>, digest?: string, noCard: Measurement[] = []) {
  const initial: Measurement[] = [...noCard]
  const tasks: Measurement[] = [...noCard]
  const reuse: Measurement[] = noCard.map(coverageOnly)
  const withoutAdoption: Measurement[] = [...noCard]
  const stages = { measured: noCard.length, fetched: 0, injected: 0, adopted: 0, retained: 0, rolledBack: 0 }
  const fetched = (item: ReportEvent) => !!item.receipt && !conflicts.has(item.receipt)
  const injected = (item: ReportEvent) => item.injected && fetched(item)
  let duplicateRuns = 0
  let ambiguousReceiptRuns = 0
  let decreasingCostRuns = 0
  let amended = false
  for (const history of runs) {
    if (digest && !history.some(item => item.event.experienceRef.digest === digest)) continue
    // A standalone rollback has no initial adoption to infer.
    const first = history.find(item => !item.row.rolledBack) ?? history[0]!
    let final = first.row
    if (history.length > 1) {
      const last = history.find(item => item.row.rolledBack)
      if (history.length !== 2 || !last || !validRollback(first, last)) {
        duplicateRuns++
        continue
      }
      amended = true
      // Missing final acceptance stays unknown. Costs are cumulative host totals.
      const { after, ...baseline } = first.row
      final = { ...baseline, ...last.row }
      if (first.row.extraCost !== undefined && last.row.extraCost !== undefined && last.row.extraCost < first.row.extraCost) {
        // Keep the safety signal and the known lower bound on cumulative cost.
        final.extraCost = first.row.extraCost
        decreasingCostRuns++
      }
    }
    initial.push(first.row)
    tasks.push(final)

    // Each stage counts runs, never feedback events. A receipt on a later
    // rollback cannot retroactively validate an unverified adoption.
    stages.measured++
    if (history.some(item => item.delivery && conflicts.has(item.delivery))) ambiguousReceiptRuns++
    if (history.some(fetched)) stages.fetched++
    if (history.some(injected)) stages.injected++
    if (final.rolledBack) stages.rolledBack++
    const adopted = first.event.decision === 'adopted' && injected(first)
    if (adopted) stages.adopted++
    else withoutAdoption.push(final)
    if (adopted && !final.rolledBack) {
      stages.retained++
      reuse.push(final)
    } else {
      // Preserve the full denominator, cost and rollback coverage. Only a
      // retained adoption supplies an acceptance pair to the reuse summary.
      reuse.push(coverageOnly(final))
    }
  }
  return { tasks, report: {
    measuredRuns: tasks.length, duplicateRuns, stages,
    ...(ambiguousReceiptRuns && { ambiguousReceiptRuns }),
    ...(decreasingCostRuns && { decreasingCostRuns }),
    ...(amended && { initialSummary: summarizeReuseOutcomes(initial) }),
    taskSummary: summarizeReuseOutcomes(tasks),
    withoutAdoptionSummary: summarizeReuseOutcomes(withoutAdoption),
    summary: summarizeReuseOutcomes(reuse),
  } }
}

/** Descriptive host outcomes only. Peer signals never enter local measurements,
 * receipt counts or evidence levels. Even retained adoption cannot prove causality. */
export function reuseReport(store: LocalEvidenceStore, digest?: string, cohortInput?: unknown) {
  if (digest !== undefined && !/^sha256:[0-9a-f]{64}$/.test(digest)) throw new Error('Expected an exact experience digest')
  if (digest && cohortInput !== undefined) throw new Error('A cohort cannot be filtered by experience')
  const cohort = cohortInput === undefined ? undefined : parseCohort(cohortInput)
  const { counts, injected, runs, conflicts } = readMeasurementHistory(store, store.feedbackEvents(), digest, cohort?.ids)
  if (cohort) {
    if (cohort.noCard.some(row => runs.has(row.runId))) throw new Error('Task has both feedback and a no-card outcome')
    const { report, tasks } = summarizeRuns(runs.values(), conflicts, undefined, cohort.noCard)
    if (report.duplicateRuns) throw new Error('Conflicting feedback for an enrolled run')
    const planned = cohort.ids.size
    const missingReports = planned - report.measuredRuns
    // Bound after - before using just the known outcomes. For example, a
    // baseline failure with unknown follow-up cannot have regressed.
    let lower = -missingReports, upper = missingReports
    for (const row of tasks) {
      lower += Number(row.after ?? false) - Number(row.before ?? true)
      upper += Number(row.after ?? true) - Number(row.before ?? false)
    }
    return { ...counts, injected, ...report, cohort: {
      planned, rosterDigest: sha256(canonicalJson([...cohort.ids].sort())),
      withFeedback: runs.size, withoutCard: cohort.noCard.length, byReason: cohort.byReason,
      missingReports, unpaired: planned - report.taskSummary.paired,
      netChangeBounds: [lower / planned, upper / planned],
    } }
  }
  return { ...counts, injected, ...summarizeRuns(runs.values(), conflicts, digest).report }
}
