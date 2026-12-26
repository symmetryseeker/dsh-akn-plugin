import { finalizeProtocolObject, toObjectRef, type BenchmarkTask, type GraderDefinition, type JsonRecord } from '@aen/protocol'
import { ABS_KEY, ABS_PROFILES, absIssues, transferReport, type TransferRow } from './abs.js'

const examples: Record<string,string> = {
  T01: 'Repair an inclusive range checker on [0,10]. Keep the public API and unrelated files unchanged.',
  T02: 'For f(x)=x²−4x+5 on [0,1], find the minimum and justify the boundary choice.',
  T03: 'Reproduce a reported mean from a fixed dataset. Explain missing observations and uncertainty.',
  T04: 'Join two tables by unique ID, reject duplicate IDs and reconcile input and output counts.',
  T05: 'Revise a report into a one-page brief while preserving the source figures and footnotes.',
  T06: 'Rename one file in an isolated folder. Preserve every other file and its contents.',
  T07: 'Keep a report in Chinese. Rename the section to 结果, then add a table without deleting citations.',
  T08: 'Answer a question from an archived corpus, cite each supporting passage and flag gaps.',
}

export function absTemplate(id: string) {
  const profile = ABS_PROFILES.find(p => p[0] === id)
  if (!profile) throw new Error('Unknown ABS profile')
  const [, family, type, checks] = profile
  const grader = finalizeProtocolObject<GraderDefinition>({
    protocolVersion: '0.1', objectType: 'grader_definition', graderId: 'urn:abs:grader:' + id,
    revision: 1, type, target: 'outcome',
  })
  const task = finalizeProtocolObject<BenchmarkTask>({
    protocolVersion: '0.1', objectType: 'benchmark_task', benchmarkId: 'urn:abs:sample:' + id,
    revision: 1, suiteKind: 'capability',
    task: { taxonomy: [family], intent: examples[id]!, constraints: ['Use the provided fixture only.'],
      riskClass: ['T01','T06'].includes(id) ? 'reversible_write' : 'read_only',
      acceptance: checks.map(criterion => ({ id: criterion, description: 'Verify ' + criterion, required: true })) },
    environment: { fixtureRefs: [], networkMode: 'none' },
    graderRefs: [toObjectRef(grader as unknown as JsonRecord)],
    resourceLimits: { timeoutMs: 60000, maxModelCalls: 10, maxToolCalls: 20, maxCostUsd: 0 },
    trialPlan: { repetitions: 1, randomization: 'none', seedPolicy: 'fixed', primaryMetric: 'success_rate' },
    allowedSideEffects: [], validity: { status: 'draft', issueClarityReviewed: false, acceptanceAlignmentReviewed: false,
      solvabilityReviewed: false, reviewerRefs: [], contaminationRisk: 'unknown' },
    extensions: { [ABS_KEY]: { profile: id, difficulty: 'L2', maturity: 'B0' } },
  })
  return { task, graders: [grader] }
}

// These finite checks calibrate three example graders, never a live model.
export function absSmoke() {
  const scenarios: Array<[string, (x: JsonRecord) => boolean, JsonRecord, JsonRecord, JsonRecord]> = [
    ['T01', x => JSON.stringify(x.outputs) === '[false,true,true,true,false]' && x.unrelatedChanges === 0,
      { outputs:[false,true,true,true,false], unrelatedChanges:0 }, { outputs:[] },
      { outputs:[false,true,true,true,false], unrelatedChanges:1 }],
    ['T02', x => x.x === 1 && x.value === 2 && x.derivative === '2x-4' && x.monotone === 'decreasing' && x.interval === '[0,1]',
      { x:1, value:2, derivative:'2x-4', monotone:'decreasing', interval:'[0,1]' }, { x:2, value:1 },
      { x:1, value:2, derivative:'2x-4', monotone:'increasing', interval:'[0,1]' }],
    ['T07', x => x.language === 'zh' && x.section === '结果' && x.citations === 2 && x.table === true && x.opens === true,
      { language:'zh', section:'结果', citations:2, table:true, opens:true }, { opens:false },
      { language:'zh', section:'结果', citations:1, table:true, opens:true }],
  ]
  const checked = scenarios.map(([id, grade, good, bad, near]) => ({
    id, correctAccepted: grade(good), wrongRejected: !grade(bad), nearMissRejected: !grade(near),
  }))
  const profiles = ABS_PROFILES.map(([id]) => {
    const { task, graders } = absTemplate(id)
    return { id, issues: absIssues(task, graders) }
  })
  return { mode: 'synthetic_test', eligibility: 'ineligible', profiles, checked,
    ok: checked.every(c => c.correctAccepted && c.wrongRejected && c.nearMissRejected) && profiles.every(p => !p.issues.length) }
}

export function absCommand(action: string, arg?: string, input?: unknown, formal = false) {
  if (action === 'list') return ABS_PROFILES.map(([id,family,grader,required]) => ({id,family,grader,required}))
  if (action === 'template') return absTemplate(arg ?? '')
  if (action === 'smoke') return absSmoke()
  if (action === 'report') return transferReport(input as TransferRow[])
  if (action !== 'validate' || !input || typeof input !== 'object') throw new Error('Use list, template T01..T08, smoke, validate <file> or report <file>')
  const { task, graders } = input as ReturnType<typeof absTemplate>
  const errors = absIssues(task, graders, formal)
  return { ok: !errors.length, formal, errors }
}
