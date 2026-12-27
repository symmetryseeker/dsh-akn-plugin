import {
  selectMvpExperienceCandidates, type MvpRankCandidate, type Contention, type Revocation,
  assessment, cardSection, claimSupport, evaluateCandidate, expired, matchExperience, sectionTokens,
  type ExperienceCard,
  type ExperienceRevision,
  type JsonRecord,
  type SearchRequest,
} from '@aen/protocol'
import type { LocalEvidenceStore, LocalExperienceSearchHit } from './index.js'
import { preferPrivateReuse } from './private-reuse.js'
import { LOCAL_NOTES } from './note-history.js'
import { repeatConflict } from './query.js'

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
  return { revoked, disputes, warnings: new Map<string, string[]>() }
}

function eligible(store: LocalEvidenceStore, state: ReturnType<typeof localState>, experience: ExperienceRevision,
  request: SearchRequest, now: Date, query?: string, secondaryQuery?: string) {
  if (store.isSupersededNote(experience)) return undefined
  if (state.revoked.has(experience.digest) || experience.evidenceRefs.some(ref => state.revoked.has(ref.digest))) return undefined
  const evidence = claimSupport(experience, digest => state.revoked.has(digest as Revocation['digest'])
    ? undefined : store.getByDigest(digest as Revocation['digest']))
  const context = {
    ...(request.context && { context: request.context }),
    ...(request.task?.taxonomy && { taskFamilies: request.task.taxonomy }),
  }
  // Recall is a union, but eligibility is an intersection. A second query
  // cannot restore an excluded note or raise evidence via an excluded claim.
  let scoped = experience
  if (secondaryQuery && secondaryQuery !== query) {
    const other = matchExperience(experience, { ...context, query: secondaryQuery }, now)
    if (!other) return undefined
    scoped = { ...experience, claims: other.claims }
  }
  const match = evaluateCandidate(scoped, { ...context, ...(query && { query }) },
    now, assessment(evidence), state.disputes.filter(c => c.claimRef.experienceRef.digest === experience.digest)
    .map(c => c.claimRef.claimId), request.policy?.minGenerality)
  if (!match || experience.namespace !== LOCAL_NOTES) return match

  // Older notes included tags as families and unconditionally claimed read_only.
  // Keep them discoverable, but never treat either default as a verified match.
  const family = experience.task.taxonomy[0]
  if (!family || (request.task?.taxonomy && !request.task.taxonomy.includes(family))) return undefined
  const risk = experience.task.riskClass
  const declared = experience.governance.safetyLabels.includes('declared-risk:' + risk)
  const ceiling = request.task?.riskClass ?? request.policy?.maxRiskClass
  if (declared && ceiling && riskRank(risk) > riskRank(ceiling)) return undefined
  const warnings: string[] = []
  if (!request.task?.taxonomy) warnings.push('family-unspecified')
  if (!declared) warnings.push('risk-unspecified')
  if (!ceiling) warnings.push('risk-ceiling-unspecified')
  warnings.push(...store.localNoteWarnings(experience))
  if (!warnings.length) return match
  state.warnings.set(experience.digest, warnings)
  return { ...match, compatibility: 'unknown' as const }
}

function card(store: LocalEvidenceStore, candidate: MvpRankCandidate, rankingExplanation: string[] = [],
  warnings: string[] = []): ExperienceCard {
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
    safetyLabels: [...new Set([...experience.governance.safetyLabels, ...warnings])],
    sourceSummary: `${experience.publisher.actorId}; ${experience.governance.visibility}; ${experience.namespace}`,
    availableSections: sections,
    estimatedSectionTokens: Object.fromEntries(sections.map((section) => [
      section,
      sectionTokens(section, values[section]),
    ])),
    scoreExplanation: [
      'Local index covers titles, summaries, task intents, tags, instructions and positive cases.',
      `Model × Harness compatibility: ${compatibilityValue}.`,
      `Applicable claim evidence: ${evidence}.`,
      ...warnings.map(reason => `Manual review required (${reason}).`),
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
  secondaryQuery?: string,
): LocalSearchResult {
  const limit = Math.min(3, request.responseBudget?.maxCards ?? request.limit ?? 3)
  const accepted: MvpRankCandidate[] = []
  const conflicts = repeatConflict(request.query ?? '', secondaryQuery)
  const state = localState(store)
  const hits = new Map<string, LocalExperienceSearchHit>()
  const budget = Math.max(limit * 20, 20)
  for (let offset = 0; accepted.length < budget; offset += 100) {
    const page = store.searchExperiences(request.query ?? '', 100, offset, secondaryQuery)
    for (const candidate of page) {
      const object = store.getByDigest(candidate.digest)
      if (object === undefined) continue
      const experience = asExperience(object)
      if (conflicts && (conflicts(experience.title) || conflicts(experience.recipe?.strategy ?? experience.summary))) continue
      if (allow && !allow(experience)) continue
      if (request.policy?.visibility && !request.policy.visibility.includes(experience.governance.visibility)) continue
      const match = eligible(store, state, experience, request, now, request.query, secondaryQuery)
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
      hits.set(experience.digest, candidate)
      if (accepted.length >= budget) break
    }
    if (page.length < 100) break
  }
  const preferences = preferPrivateReuse(store, accepted, hits, request.query ?? '')
  return {
    cards: selectMvpExperienceCandidates(accepted, limit, now)
      .map((ranked) => card(store, ranked, [
        hits.get(ranked.experience.digest)?.lexicalMatch ?? 'Local browsing without a text query.',
        ...(preferences.has(ranked.experience.digest) ? [preferences.get(ranked.experience.digest)!] : []),
        ...ranked.scoreExplanation,
      ], state.warnings.get(ranked.experience.digest))),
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
  if (store.isSupersededNote(experience)) throw new Error('This note was superseded by an approved revision')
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
      const section = cardSection(experience)
      section.safetyLabels = [...new Set([...section.safetyLabels, ...store.localNoteWarnings(experience)])]
      sections.card = section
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
