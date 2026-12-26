import type { ExperienceRevision } from './schemas.js'
import { matchExperience, type MatchContext } from './applicability.js'
import { GENERALITY_RANK } from './mvp-ranking.js'
import { claimSupport } from './evidence.js'

type Generality = keyof typeof GENERALITY_RANK
type Support = ReturnType<typeof claimSupport>
export type ClaimAssessment = { id: string; supported: boolean; families: string[]; harmed: boolean }

export function assessment(support: Support): ClaimAssessment[] {
  return [...support.supported].map(id => ({
    id, supported: true, families: [...support.transfers.get(id) ?? []].sort(), harmed: support.negative.has(id),
  }))
}

export function evaluateCandidate(experience: ExperienceRevision, input: MatchContext, now: Date,
  claims: ClaimAssessment[], disputed: string[], minimum?: string) {
  const match = matchExperience(experience, input, now)
  if (!match) return undefined
  const contestedClaimIds: string[] = []
  let verifiedGenerality: Generality | undefined
  for (const c of match.claims) {
    const result = claims.find(a => a.id === c.claimId)
    if (c.evidenceLevel === 'H4' || (c.evidenceLevel === 'H3' && !result?.supported)) return undefined
    if (disputed.includes(c.claimId) || c.contradictingEvidenceRefs.length || result?.harmed) {
      contestedClaimIds.push(c.claimId)
      continue
    }
    // Only claim-specific transfer trials qualify. Multiple tags on one benchmark count once.
    if (result?.families.length && input.taskFamilies?.some(f => result.families.includes(f))) {
      const scope = new Set(result.families).size >= 2 ? 'domain' : 'scene_specific'
      if (!verifiedGenerality || GENERALITY_RANK[scope] > GENERALITY_RANK[verifiedGenerality]) verifiedGenerality = scope
    }
  }
  if (contestedClaimIds.length || match.compatibility === 'unknown') verifiedGenerality = undefined
  if (minimum !== undefined && (!Object.hasOwn(GENERALITY_RANK, minimum) || !verifiedGenerality ||
    GENERALITY_RANK[verifiedGenerality] < GENERALITY_RANK[minimum as Generality])) return undefined
  return {
    compatibility: match.compatibility, evidence: match.evidence,
    ...(verifiedGenerality ? { verifiedGenerality } : {}),
    ...(contestedClaimIds.length ? { contestedClaimIds } : {}),
  }
}
