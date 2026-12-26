import { validateProtocolObject } from './validation.js'
import type { BenchmarkTask, GraderDefinition } from './schemas.js'
import type { JsonRecord } from './digest.js'

export function assertBenchmarkCriteria(benchmark: BenchmarkTask): void {
  const criteria = benchmark.task.acceptance
  if (!criteria.some(c => c.required)) throw new Error('Benchmark requires at least one required acceptance criterion')
  if (new Set(criteria.map(c => c.id)).size !== criteria.length) throw new Error('Duplicate acceptance criterion id')
  const v = benchmark.validity
  if (v.status === 'validated' && (!v.issueClarityReviewed || !v.acceptanceAlignmentReviewed ||
    !v.solvabilityReviewed || !v.reviewerRefs.length || !v.reviewedAt || v.contaminationRisk === 'high')) {
    throw new Error('Validated Benchmark lacks a complete review or has high contamination risk')
  }
}

export const ABS_KEY = 'https://aen.dev/extensions/abs/0.1'
export const ABS_PROFILES = [
  ['T01','software-engineering','code', ['fail-to-pass','pass-to-pass','scope']],
  ['T02','mathematics','hybrid', ['result','derivation','domain','boundary']],
  ['T03','scientific-research','hybrid', ['method','evidence','reproduction']],
  ['T04','data-analysis','code', ['data-integrity','method','result']],
  ['T05','document-generation','hybrid', ['facts','constraints','usable-output']],
  ['T06','tool-operation','code', ['target-state','permissions','side-effects']],
  ['T07','multi-turn','hybrid', ['new-requirements','retention','no-regression','usable-output']],
  ['T08','information-retrieval','hybrid', ['sources','entailment','coverage']],
] as const

export const ABS_GROUPS = {
  A: 'no_experience', B: 'budget_matched_retrieval', C: 'self', D: 'network', E: 'self_and_network',
} as const

export interface AbsMetadata {
  profile: string
  difficulty: string
  maturity: string
  distance?: string
  sourceFamily?: string
  sourceFixtureDigests?: string[]
  dataset?: string
}

export function absIssues(task: BenchmarkTask, graders: GraderDefinition[] = [], formal = false): string[] {
  const errors: string[] = []
  if (task?.objectType !== 'benchmark_task' || !validateProtocolObject(task).ok) return ['INVALID_BENCHMARK_OBJECT']
  if (!Array.isArray(graders)) return ['INVALID_GRADER_LIST']
  try { assertBenchmarkCriteria(task) } catch (e) { errors.push((e as Error).message) }
  const meta = task.extensions?.[ABS_KEY] as AbsMetadata | undefined
  const profile = ABS_PROFILES.find(p => p[0] === meta?.profile)
  if (!profile || !meta) return [...errors, 'ABS_PROFILE_REQUIRED']
  if (task.task.taxonomy[0] !== profile[1]) errors.push('FAMILY_MISMATCH')
  if (typeof meta.difficulty !== 'string' || !/^L[1-5]$/.test(meta.difficulty)) errors.push('INVALID_DIFFICULTY')
  if (meta.maturity === 'B1' && (task.validity.status !== 'reviewed' || !task.validity.reviewerRefs.length ||
    !task.validity.reviewedAt)) errors.push('REVIEW_REQUIRED')
  if (typeof meta.maturity !== 'string' || !/^B[0-4]$/.test(meta.maturity)) errors.push('INVALID_MATURITY')
  if (!['success_rate','quality','cost_usd','latency_ms'].includes(task.trialPlan.primaryMetric)) errors.push('UNSUPPORTED_METRIC')
  for (const id of profile[3]) {
    if (!task.task.acceptance.some(c => c.id === id && c.required)) errors.push('MISSING_REQUIRED:' + id)
  }
  if (task.suiteKind === 'transfer') {
    if (typeof meta.distance !== 'string' || !/^D[0-4]$/.test(meta.distance) ||
      !ABS_PROFILES.some(p => p[1] === meta.sourceFamily)) errors.push('TRANSFER_SCOPE_REQUIRED')
    if (meta.distance === 'D3' && meta.sourceFamily === profile[1]) errors.push('CROSS_FAMILY_REQUIRED')
    if (meta.distance === 'D1' && meta.sourceFamily !== profile[1]) errors.push('SAME_FAMILY_REQUIRED')
    if (meta.sourceFixtureDigests !== undefined && !Array.isArray(meta.sourceFixtureDigests)) return [...errors,'INVALID_SOURCE_FIXTURES']
    if (meta.distance !== 'D0' && task.environment.fixtureRefs.some(ref => meta.sourceFixtureDigests?.includes(ref.digest))) {
      errors.push('SOURCE_TARGET_OVERLAP')
    }
  }
  if (formal || task.validity.status === 'validated' || ['B2','B3','B4'].includes(meta.maturity)) {
    if (task.validity.status !== 'validated' || !['B2','B3','B4'].includes(meta.maturity)) errors.push('VALIDATED_B2_REQUIRED')
    if (task.validity.contaminationRisk !== 'low') errors.push('CONTAMINATION_REVIEW_REQUIRED')
    if (!task.environment.fixtureRefs.length) errors.push('FIXTURES_REQUIRED')
    if (task.suiteKind === 'transfer' && (!meta.sourceFixtureDigests?.length ||
      meta.sourceFixtureDigests.some(d => typeof d !== 'string' || !/^sha256:[0-9a-f]{64}$/.test(d)))) errors.push('SOURCE_FIXTURES_REQUIRED')
    if (task.resourceLimits.maxCostUsd === undefined || !task.trialPlan.seedPolicy) errors.push('FREEZE_COST_AND_SEED')
    if (!graders.some(g => g?.type === profile[2] && task.graderRefs.some(r => r.digest === g.digest))) errors.push('GRADER_TYPE_MISMATCH')
    for (const ref of task.graderRefs) {
      const g = graders.find(g => g?.objectType === 'grader_definition' && g.digest === ref.digest && g.graderId === ref.refId)
      if (ref.objectType !== 'grader_definition' || !g || !validateProtocolObject(g).ok || !(g.rubricRef || g.implementationRef) || !g.calibrationSetRef ||
        !['correctAccepted','wrongRejected','nearMissRejected'].every(k => g.calibrationMetrics?.[k] === 1)) {
        errors.push('UNCALIBRATED_GRADER:' + ref.refId)
      }
    }
    if (['B3','B4'].includes(meta.maturity) && new Set(task.validity.reviewerRefs.map(r => r.actorId)).size < 2) {
      errors.push('ADDITIONAL_REVIEW_REQUIRED')
    }
  }
  return errors
}

export function assertAbsIfDeclared(task: BenchmarkTask, lookup: (digest: BenchmarkTask['digest']) => JsonRecord | undefined,
  formal = false): void {
  if (!Object.hasOwn(task.extensions ?? {}, ABS_KEY)) return // Legacy AEXP 0.1 tasks retain their own profile.
  const graders = task.graderRefs.map(r => lookup(r.digest)).filter(Boolean) as GraderDefinition[]
  const errors = absIssues(task, graders, formal)
  if (errors.length) throw new Error('ABS: ' + errors.join(', '))
}
