import {
  selectMvpExperienceCandidates, type MvpRankCandidate, type Contention, type Revocation,
  assessment, cardSection, claimSupport, evaluateCandidate, expired, sectionTokens,
  type ExperienceCard,
  type ExperienceRevision,
  type JsonRecord,
  type SearchRequest,
} from '@aen/protocol'
import type { LocalEvidenceStore } from './index.js'

const LEVEL = { H0: 0, H1: 1, H2: 2, H3: 3, H4: 4 } as const
const RISK = { read_only: 0, reversible_write: 1, external_write: 2, destructive: 3 } as const
type EvidenceLevelName = keyof typeof LEVEL

export interface LocalSearchResult {
  cards: ExperienceCard[]
}

export interface FetchedExperienceSections {
  experienceRef: {
    experienceId: string
    revision: number
    digest: `sha256:${string}`
  }
  sections: JsonRecord
}

function asExperience(value: JsonRecord): ExperienceRevision {
  if (value.objectType !== 'experience_revision') throw new Error('object is not an ExperienceRevision')
  return value as unknown as ExperienceRevision
}

function levelRank(value: string): number {
  return LEVEL[value as EvidenceLevelName] ?? -1
}

function riskRank(value: string): number {
  return RISK[value as keyof typeof RISK] ?? Number.POSITIVE_INFINITY
}

function localState(store: LocalEvidenceStore) {
  const revoked = new Set(store.listObjects('revocation').flatMap(row =>
    (store.getByDigest(row.digest) as Revocation).affectedDigests))
  const disputes = store.listObjects('contention').map(row => store.getByDigest(row.digest) as Contention)
    .filter(c => !c.resolvedAt && c.contradicting.length && !revoked.has(c.digest))
  return { revoked, disputes }
}

function eligible(store: LocalEvidenceStore, state: ReturnType<typeof localState>, experience: ExperienceRevision,
  request: SearchRequest, now: Date) {
  if (state.revoked.has(experience.digest) || experience.evidenceRefs.some(ref => state.revoked.has(ref.digest))) return undefined
  const evidence = claimSupport(experience, digest => state.revoked.has(digest as Revocation['digest'])
    ? undefined : store.getByDigest(digest as Revocation['digest']))
  return evaluateCandidate(experience, {
    ...(request.context && { context: request.context }),
    ...(request.task?.taxonomy && { taskFamilies: request.task.taxonomy }),
  }, now, assessment(evidence), state.disputes.filter(c => c.claimRef.experienceRef.digest === experience.digest)
    .map(c => c.claimRef.claimId), request.policy?.minGenerality)
}

function card(store: LocalEvidenceStore, candidate: MvpRankCandidate, rankingExplanation: string[] = []): ExperienceCard {
  const { experience, compatibility: compatibilityValue, evidence, verifiedGenerality, contestedClaimIds } = candidate
  const sections = ['card', 'claims', 'applicability', 'task', 'governance']
  if (experience.recipe !== undefined) sections.push('recipe')
  if (experience.cases !== undefined) sections.push('cases')
  if (experience.evidenceRefs.length > 0) sections.push('evidence')
  if (experience.artifactRefs.length > 0) sections.push('artifacts')
  const values = projectSections(store, experience, sections)
  return {
    experienceId: experience.experienceId,
    revision: experience.revision,
    digest: experience.digest,
    title: experience.title,
    summary: experience.summary,
    intendedUseSummary: experience.intendedUses,
    outOfScopeSummary: experience.outOfScopeUses,
    knownFailureSummary: experience.knownFailureModes,
    taskFamilies: experience.applicability.taskFamilies,
    compatibility: compatibilityValue,
    maxEvidenceLevel: evidence!,
    ...(verifiedGenerality && { verifiedGenerality }),
    ...(contestedClaimIds && { contestedClaimIds }),
    ...(experience.metricSummary === undefined ? {} : { metricSummary: experience.metricSummary }),
    ...(experience.cases?.[0] === undefined ? {} : {
      positiveCaseSummary: experience.cases[0].positive.outcomeSummary,
      negativeCaseSummary: experience.cases[0].negative.outcomeSummary,
    }),
    safetyLabels: experience.governance.safetyLabels,
    sourceSummary: `${experience.publisher.actorId}; ${experience.governance.visibility}; ${experience.namespace}`,
    availableSections: sections,
    estimatedSectionTokens: Object.fromEntries(sections.map((section) => [
      section,
      sectionTokens(section, values[section]),
    ])),
    scoreExplanation: [
      'Local SQLite FTS match over title, summary, task, recipe, and cases.',
      `Model × Harness compatibility: ${compatibilityValue}.`,
      `Applicable claim evidence: ${evidence}.`,
      ...rankingExplanation,
    ],
  }
}

/** Resolve one preregistered immutable Experience without relying on FTS recall order. */
export function localExperienceCard(
  store: LocalEvidenceStore,
  selector: string,
  request: SearchRequest,
  now = new Date(),
): ExperienceCard {
  const inspected = store.inspect(selector)
  if (inspected === undefined || inspected.summary.objectType !== 'experience_revision') {
    throw new Error(`experience revision not found: ${selector}`)
  }
  const experience = asExperience(inspected.object)
  if (store.getExperienceReview(experience.digest)?.state === 'rejected') throw new Error('experience revision was rejected')
  if (expired(experience, now)) throw new Error('experience revision is expired')
  const match = eligible(store, localState(store), experience, request, now)
  if (!match || match.compatibility === 'unknown' || match.contestedClaimIds?.length) {
    throw new Error('experience revision is incompatible with the scheduled task or configuration, unresolved, or disputed')
  }
  return card(store, { experience, ...match, recallRank: 0 }, ['Selected by immutable preregistered Experience ref.'])
}

export function searchLocalExperiences(
  store: LocalEvidenceStore,
  request: SearchRequest,
  now = new Date(),
  allow?: (experience: ExperienceRevision) => boolean,
): LocalSearchResult {
  const limit = Math.min(3, request.responseBudget?.maxCards ?? request.limit ?? 3)
  const accepted: MvpRankCandidate[] = []
  const state = localState(store)
  const budget = Math.max(limit * 20, 20)
  for (let offset = 0; accepted.length < budget; offset += 100) {
    const page = store.searchExperiences(request.query ?? '', 100, offset)
    for (const candidate of page) {
      const object = store.getByDigest(candidate.digest)
      if (object === undefined) continue
      const experience = asExperience(object)
      if (allow && !allow(experience)) continue
      if (request.policy?.visibility && !request.policy.visibility.includes(experience.governance.visibility)) continue
      const match = eligible(store, state, experience, request, now)
      if (!match) continue
      if (
        request.policy?.maxRiskClass !== undefined &&
        riskRank(experience.task.riskClass) > riskRank(request.policy.maxRiskClass)
      ) continue
      const evidence = match.evidence
      if (request.policy?.minEvidenceLevel !== undefined && levelRank(evidence) < levelRank(request.policy.minEvidenceLevel)) {
        continue
      }
      if (
        request.policy?.allowedLicenses !== undefined &&
        (experience.governance.license === undefined || !request.policy.allowedLicenses.includes(experience.governance.license))
      ) continue
      if (
        request.policy?.maxMeanCostUsd !== undefined &&
        (experience.metricSummary?.costUsd?.mean === undefined ||
          experience.metricSummary.costUsd.mean > request.policy.maxMeanCostUsd)
      ) continue
      if (
        request.policy?.maxP95LatencyMs !== undefined &&
        (experience.metricSummary?.latencyMs?.p95 === undefined ||
          experience.metricSummary.latencyMs.p95 > request.policy.maxP95LatencyMs)
      ) continue
      accepted.push({ experience, ...match, recallRank: accepted.length })
      if (accepted.length >= budget) break
    }
    if (page.length < 100) break
  }
  return {
    cards: selectMvpExperienceCandidates(accepted, limit, now)
      .map((ranked) => card(store, ranked, ranked.scoreExplanation)),
  }
}

const SECTION_NAMES = new Set([
  'card',
  'claims',
  'applicability',
  'recipe',
  'cases',
  'evidence',
  'artifacts',
  'task',
  'governance',
])

export function fetchExperienceSections(
  store: LocalEvidenceStore,
  selector: string,
  include: string[],
): FetchedExperienceSections {
  const inspected = store.inspect(selector)
  if (inspected === undefined || inspected.summary.objectType !== 'experience_revision') {
    throw new Error(`experience revision not found: ${selector}`)
  }
  const experience = asExperience(inspected.object)
  if (store.getExperienceReview(experience.digest)?.state === 'rejected' || expired(experience, new Date()) ||
    localState(store).revoked.has(experience.digest)) throw new Error('Experience is rejected, revoked or expired')
  return {
    experienceRef: { experienceId: experience.experienceId, revision: experience.revision, digest: experience.digest },
    sections: projectSections(store, experience, include),
  }
}

function projectSections(store: LocalEvidenceStore, experience: ExperienceRevision, include: string[]) {
  const sections: JsonRecord = {}
  for (const name of include) {
    if (!SECTION_NAMES.has(name)) throw new Error(`unsupported Experience section: ${name}`)
    if (name === 'card') {
      sections.card = cardSection(experience)
    } else if (name === 'evidence') {
      sections.evidence = experience.evidenceRefs.map((ref) => ({
        ref,
        object: store.getByDigest(ref.digest) ?? null,
      }))
    } else if (name === 'artifacts') {
      sections.artifacts = experience.artifactRefs.map((ref) => ({
        ref,
        object: store.getByDigest(ref.digest) ?? null,
      }))
    } else {
      const value = (experience as unknown as JsonRecord)[name]
      if (value !== undefined) sections[name] = value
    }
  }
  return sections
}
