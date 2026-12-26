import { describe, expect, it } from 'vitest'
import { evaluateCandidate, matchScope, selectMvpExperienceCandidates, type ExperienceRevision } from '../src/index.js'

function experience(
  suffix: string,
  options: {
    evidence: 'H1' | 'H2' | 'H3'
    quality?: number
    cost?: number
    latency?: number
    negative?: boolean
    applicability?: { taskFamilies: string[]; generality?: 'universal' | 'domain' | 'scene_specific' }
  },
): ExperienceRevision {
  return {
    experienceId: `urn:aen:experience:ranking:${suffix}`,
    digest: `sha256:${suffix.repeat(64).slice(0, 64)}`,
    createdAt: '2026-08-01T00:00:00Z',
    kind: options.negative ? 'negative_result' : 'strategy',
    claims: [{ evidenceLevel: options.evidence, contradictingEvidenceRefs: [] }],
    ...(options.applicability === undefined ? {} : { applicability: options.applicability }),
    ...(options.quality === undefined && options.cost === undefined && options.latency === undefined ? {} : {
      metricSummary: {
        sampleSize: 10,
        ...(options.quality === undefined ? {} : { quality: { mean: options.quality } }),
        ...(options.cost === undefined ? {} : { costUsd: { mean: options.cost } }),
        ...(options.latency === undefined ? {} : { latencyMs: { p95: options.latency } }),
        method: 'ranking-test',
      },
    }),
  } as unknown as ExperienceRevision
}

describe('MVP deterministic sparse reranking', () => {
  it('retains a primary, a negative boundary, and a Pareto alternative when available', () => {
    const candidates = [
      { experience: experience('a', { evidence: 'H3', quality: 0.95, cost: 1, latency: 1_000 }), compatibility: 'exact' as const, recallRank: 0 },
      { experience: experience('b', { evidence: 'H2', quality: 0.4, cost: 0.4, latency: 900, negative: true }), compatibility: 'compatible' as const, recallRank: 1 },
      { experience: experience('c', { evidence: 'H2', quality: 0.85, cost: 0.1, latency: 100 }), compatibility: 'exact' as const, recallRank: 2 },
      { experience: experience('d', { evidence: 'H1', quality: 0.5, cost: 2, latency: 2_000 }), compatibility: 'unknown' as const, recallRank: 3 },
    ]
    const first = selectMvpExperienceCandidates(candidates, 3, new Date('2026-08-20T00:00:00Z'))
    const second = selectMvpExperienceCandidates(candidates, 3, new Date('2026-08-20T00:00:00Z'))
    expect(first.map(({ experience: value, role }) => [value.experienceId, role])).toEqual([
      ['urn:aen:experience:ranking:a', 'primary'],
      ['urn:aen:experience:ranking:b', 'near_negative'],
      ['urn:aen:experience:ranking:c', 'pareto_alternative'],
    ])
    expect(second).toEqual(first)
    expect(first.every((candidate) => candidate.scoreExplanation.length >= 5)).toBe(true)
  })

  it('scores observed transfer only, never a publisher label', () => {
    const candidate = { experience: experience('u', { evidence: 'H1', applicability: { taskFamilies: ['math'], generality: 'universal' } }),
      compatibility: 'exact' as const, recallRank: 1 }
    const other = { ...candidate, experience: experience('z', { evidence: 'H1' }) }
    const score = (value: typeof candidate) => selectMvpExperienceCandidates([value], 1, new Date('2026-08-20T00:00:00Z'))[0]!.score
    expect(score(candidate)).toBe(score(other))
    const verified = { ...candidate, verifiedGenerality: 'universal' as const }
    expect(score(verified) - score(other)).toBeCloseTo(6)
    expect(selectMvpExperienceCandidates([candidate, { ...other, recallRank: 0 }], 1)[0]?.experience).toBe(other.experience)
  })
})

describe('claim-scoped transfer and selector gates', () => {
  it('does not infer host compatibility from missing or unrelated context', () => {
    const scope = {taskFamilies:['math'],environmentSelectors:[
      {path:'environment.os.family',operator:'equals' as const,value:'linux'},
    ]}
    expect(matchScope(scope,{})).toBe('unknown')
    expect(matchScope(scope,{taskFamilies:['other']})).toBe('incompatible')
    expect(matchScope(scope,{context:{environment:{os:{family:'windows'},capturedAt:'2026-08-01T00:00:00Z'}}})).toBe('incompatible')
    expect(matchScope(scope,{context:{environment:{os:{family:'linux'},capturedAt:'2026-08-01T00:00:00Z'}}})).toBe('exact')
  })
  it('caps transfer credit at measured scope and removes it on dispute or harm', () => {
    const x = experience('x',{evidence:'H3',applicability:{taskFamilies:['math','code','docs'],generality:'universal'}})
    x.governance = {} as ExperienceRevision['governance']
    x.claims[0]!.claimId = 'c'
    x.claims[0]!.scope = x.applicability
    const check = (family:string, harmed=false, dispute=false, minimum?:string) =>
      evaluateCandidate(x,{taskFamilies:[family]},new Date(),[
        {id:'c',supported:true,families:['math','code'],harmed},
      ],dispute?['c']:[],minimum)
    expect(check('math')?.verifiedGenerality).toBe('domain')
    expect(check('docs')?.verifiedGenerality).toBeUndefined()
    expect(check('code',true)?.verifiedGenerality).toBeUndefined()
    expect(check('math',false,true)?.contestedClaimIds).toEqual(['c'])
    expect(check('math',false,false,'universal')).toBeUndefined()
  })
})
