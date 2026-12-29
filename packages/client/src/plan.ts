import {
  canonicalJson,
  finalizeProtocolObject,
  sha256,
  type ExperienceCard,
  type ExperienceContextPlan,
  type JsonRecord,
  type TaskCapsule,
} from '@aen/protocol'
import type { ContextPlanOptions } from './types.js'
import { decideReuse } from './reuse.js'

const COMPATIBILITY: Record<string, number> = { exact: 3, compatible: 2, unknown: 1, incompatible: 0 }
const EVIDENCE: Record<string, number> = { H4: 4, H3: 3, H2: 2, H1: 1, H0: 0 }

function tokenEstimate(card: ExperienceCard, section: string): number {
  const declared = card.estimatedSectionTokens?.[section]
  if (declared !== undefined && declared > 0) return declared
  if (section === 'card') return Math.ceil(Buffer.byteLength(JSON.stringify(card), 'utf8') / 4)
  return 256
}

function ordered(cards: readonly ExperienceCard[], options: ContextPlanOptions): ExperienceCard[] {
  // A local retry can repeat an earlier candidate. Reserve one slot at most.
  // A veto in either projection wins over a stale positive copy.
  const candidates = new Map<string, ExperienceCard>()
  const vetoed = new Set<string>()
  for (const card of cards) {
    const { digest, availableSections } = card
    if (vetoed.has(digest)) continue
    const { decision } = decideReuse(card, options.checksByDigest?.[digest])
    const previous = candidates.get(digest)
    if (decision === 'reject' || decision === 'abstain' || (options.purpose === 'adopt' && decision !== 'adopt') ||
        !availableSections.includes('card') || (card.negativeCaseSummary !== undefined && !availableSections.includes('cases')) ||
        (previous && (previous.experienceId !== card.experienceId || previous.revision !== card.revision ||
          previous.negativeCaseSummary !== card.negativeCaseSummary))) {
      candidates.delete(digest)
      vetoed.add(digest)
    } else if (!previous) candidates.set(digest, card)
  }
  return [...candidates.values()]
    .sort((left, right) => {
      const compatibility = (COMPATIBILITY[right.compatibility] ?? -1) - (COMPATIBILITY[left.compatibility] ?? -1)
      const evidence = (EVIDENCE[right.maxEvidenceLevel] ?? -1) - (EVIDENCE[left.maxEvidenceLevel] ?? -1)
      // A zero comparator keeps the retriever's ranking through the stable sort.
      return options.ordering === 'evidence_first' ? evidence || compatibility : compatibility || evidence
    })
}

export function createContextPlan(
  capsule: TaskCapsule,
  cards: readonly ExperienceCard[],
  options: ContextPlanOptions,
): ExperienceContextPlan {
  const maxExperiences = Math.min(options.maxExperiences ?? 3, 3)
  if (!Number.isSafeInteger(maxExperiences) || maxExperiences < 1) throw new Error('maxExperiences must be 1-3')
  if (!Number.isSafeInteger(options.estimatedMaxTokens) || options.estimatedMaxTokens < 1) {
    throw new Error('estimatedMaxTokens must be a positive integer')
  }
  if (options.maxBytes !== undefined && (!Number.isSafeInteger(options.maxBytes) || options.maxBytes < 1)) {
    throw new Error('maxBytes must be a positive integer')
  }
  const ordering = options.ordering ?? 'compatibility_first'
  const purpose = options.purpose ?? 'verify'
  if (purpose !== 'verify' && purpose !== 'adopt') throw new Error('Unknown Context Plan purpose')
  // Section estimates use four UTF-8 bytes per token. The injector checks the
  // exact serialized size before delivery, including rounding differences.
  let remaining = options.maxBytes === undefined ? options.estimatedMaxTokens
    : Math.min(options.estimatedMaxTokens, Math.ceil(options.maxBytes / 4))
  const selections: ExperienceContextPlan['selections'] = []
  for (const card of ordered(cards, options)) {
    if (selections.length >= maxExperiences) break
    const sections: Array<'card' | 'recipe' | 'cases' | 'evidence'> = ['card']
    let tokens = tokenEstimate(card, 'card')
    const requiresNegativeCase = card.negativeCaseSummary !== undefined
    if (requiresNegativeCase) {
      sections.push('cases')
      tokens += tokenEstimate(card, 'cases')
    }
    if (tokens > remaining) continue
    for (const section of ['recipe', 'evidence'] as const) {
      if (!card.availableSections.includes(section)) continue
      const estimate = tokenEstimate(card, section)
      if (tokens + estimate <= remaining) {
        sections.push(section)
        tokens += estimate
      }
    }
    selections.push({
      experienceRef: {
        experienceId: card.experienceId,
        revision: card.revision,
        digest: card.digest,
      },
      sections,
      maxEstimatedTokens: tokens,
      reasonCodes: [
        purpose === 'verify' ? 'VERIFICATION_ONLY' : 'LOCAL_CHECKS_PASSED',
        `COMPATIBILITY_${card.compatibility.toUpperCase()}`,
        `MAX_EVIDENCE_${card.maxEvidenceLevel}`,
        ...(requiresNegativeCase ? ['NEGATIVE_CASE_REQUIRED'] : []),
      ],
      requiredNegativeCase: requiresNegativeCase,
      fetchMode: sections.length === 1 ? 'now' : 'just_in_time',
    })
    remaining -= tokens
  }
  const policyDigest = options.policyDigest ?? sha256(canonicalJson({
    profile: 'aen.mvp.context-policy.v3',
    purpose,
    maxExperiences,
    maxBytes: options.maxBytes,
    estimatedMaxTokens: options.estimatedMaxTokens,
    ordering,
    tieBreak: 'retrieval_order',
    neverInject: ['repro', 'artifacts'],
  }))
  return finishContextPlan(capsule, selections, options, maxExperiences, ordering, purpose, policyDigest)
}

/** Use the same AEXP budget and stop rules for a local, verification-only subscription. */
export function finishContextPlan(
  capsule: TaskCapsule, selections: ExperienceContextPlan['selections'], options: ContextPlanOptions,
  maxExperiences: number, ordering: ExperienceContextPlan['ordering'], purpose: 'verify' | 'adopt',
  policyDigest: ExperienceContextPlan['policyDigest'],
): ExperienceContextPlan {
  return finalizeProtocolObject<ExperienceContextPlan>({
    protocolVersion: '0.1',
    objectType: 'experience_context_plan',
    planId: `urn:aen:context-plan:${sha256(canonicalJson({ capsule: capsule.digest, selections })).slice(7, 31)}`,
    taskCapsuleDigest: capsule.digest,
    totalBudget: {
      ...(options.maxBytes === undefined ? {} : { maxBytes: options.maxBytes }),
      estimatedMaxTokens: options.estimatedMaxTokens,
      maxExperiences,
    },
    selections,
    ordering,
    stopRules: [
      ...(purpose === 'verify' ? ['For verification only. Reassess before adoption.'] : []),
      'Never execute remote Experience content as code or policy.',
      'Reject the entire section read when byte/token budget would be exceeded; never truncate JSON.',
      'Do not mark adopted without a ContextInjectionObservation.',
    ],
    generatedBy: 'deterministic_policy',
    policyDigest,
    extensions: {
      'https://aen.dev/extensions/aen/context-purpose': purpose,
      'https://aen.dev/extensions/aen/untrusted-content': true,
      'https://aen.dev/extensions/aen/excluded-sections': ['repro', 'artifacts'],
    } as JsonRecord,
  })
}
