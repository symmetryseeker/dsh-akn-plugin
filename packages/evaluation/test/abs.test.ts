import { describe, it, expect } from 'vitest'
import { finalizeProtocolObject, type BenchmarkTask } from '@aen/protocol'
import { ABS_KEY, absIssues, absSmoke, absTemplate, transferReport, type TransferRow } from '../src/index.js'

describe('ABS draft, calibration and transfer gates', () => {
  it('checks eight templates and three synthetic canaries without claiming evidence', () => {
    const result = absSmoke()
    expect(result.ok).toBe(true)
    expect(result.eligibility).toBe('ineligible')
    expect(result.profiles).toHaveLength(8)
    expect(result.checked).toHaveLength(3)
    const {task,graders} = absTemplate('T02')
    expect(absIssues(task,graders,true)).toEqual(expect.arrayContaining([
      'VALIDATED_B2_REQUIRED','FIXTURES_REQUIRED','CONTAMINATION_REVIEW_REQUIRED',
      'UNCALIBRATED_GRADER:urn:abs:grader:T02',
    ]))
  })
  it('requires family hard checks and rejects relabeled same-family transfer', () => {
    const {task,graders} = absTemplate('T01')
    const {digest,...draft} = task
    draft.task.acceptance.pop()
    const transfer = finalizeProtocolObject<BenchmarkTask>({...draft,suiteKind:'transfer',extensions:{
      [ABS_KEY]:{profile:'T01',difficulty:'L3',maturity:'B0',distance:'D3',sourceFamily:'software-engineering'},
    }})
    expect(absIssues(transfer,graders)).toEqual(expect.arrayContaining(['MISSING_REQUIRED:scope','CROSS_FAMILY_REQUIRED']))
  })
  it('pairs complete runs, retains misses, weights tasks equally, and rejects reused observations', () => {
    const rows: TransferRow[] = []
    for (const task of ['help','harm']) for (let r=0;r<(task === 'help'?3:1);r++) {
      for (const arm of ['A','B','C','D','E'] as const) rows.push({
        task, family:'mathematics',cell:'m1h1',repeat:r,arm,runId:task+r+arm,
        success:task === 'help' ? arm === 'D' : arm === 'A', injected:task === 'help' && arm === 'D',
        costUsd:0,latencyMs:10,
      })
    }
    const d = transferReport(rows).comparisons.find(c=>c.base==='A' && c.arm==='D')
    expect(d).toMatchObject({tasks:2,positive:0.5,negative:0.5,net:0,injectionRate:0.5})
    expect(()=>transferReport(rows.slice(1))).toThrow(/Incomplete/)
    expect(()=>transferReport([...rows,rows[0]!])).toThrow(/Duplicate/)
  })
})
