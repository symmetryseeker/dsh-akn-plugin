import { randomUUID } from 'node:crypto'
import {
  canonicalJson,
  finalizeProtocolObject,
  sha256,
  type ContextInjectionObservation,
  type JsonRecord,
} from '@aen/protocol'
import type { ExperienceRevisionRef, InjectionInput, InjectionResult, RevisionInjectionReceipt } from './types.js'
import { checkRevision, type Admission, type GovernanceReceipt, type RevisionBudget } from './governance.js'
import { assessLinkedTransferUtility, assessTransferUtility, type LinkedTransferBlock, type TransferBlock } from './utility.js'

export function governanceKey(scope: string, ref: ExperienceRevisionRef): string {
  if (!scope || !ref.experienceId || !ref.digest || !Number.isSafeInteger(ref.revision) || ref.revision < 1)
    throw new Error('Invalid revision key')
  return canonicalJson([scope, ref.experienceId, ref.revision, ref.digest])
}

export interface InjectionPolicy {
  scope: string
  ledger: RevisionBudget
  exposureId: string
  maximumLoss: number
  /** Resolve the latest authenticated status after fetching the resource. */
  lookup(key: string): Promise<{
    receipts: readonly GovernanceReceipt[]
    /** Supply exposures on every block when known. [] explicitly declares an isolated block. */
    blocks: readonly (TransferBlock | LinkedTransferBlock)[]
  }>
  values: { correction: number; regression: number }
}

function transferAdmission(
  blocks: readonly (TransferBlock | LinkedTransferBlock)[],
  values: InjectionPolicy['values'],
): Admission {
  if (blocks.every((b): b is LinkedTransferBlock => 'exposures' in b && Array.isArray(b.exposures))) {
    return assessLinkedTransferUtility(blocks, values).decision
  }
  const { decision } = assessTransferUtility(blocks, values)
  // Missing exposure data in a partially linked sample cannot imply independence.
  // Preserve hard failures and losses, and support wholly unlinked legacy inputs.
  if (decision === 'eligible' && blocks.some(b => 'exposures' in b)) return 'shadow'
  return decision
}

/** Opt-in single-revision entry point. Pre-register its dependency chain.
 * After an injection attempt settle the exposure using the observed outcome.
 * Uncertain delivery keeps the reservation until the caller reconciles it. */
export async function injectGovernedRevision(input: InjectionInput, policy: InjectionPolicy) {
  if (input.plan.selections.length !== 1) throw new Error('Expected exactly one governed revision')
  const selection = input.plan.selections[0]!
  const ref = selection.experienceRef
  const key = governanceKey(policy.scope, ref)
  return injectContextPlan({
    ...input,
    async inject(payload) {
      const item = payload[0]!
      if (payload.length !== 1 || governanceKey(policy.scope, item.experienceRef) !== key ||
          Object.keys(item.sections).some(k => !selection.sections.includes(k as never)))
        throw new Error('Unplanned governed payload')
      const { receipts, blocks } = await policy.lookup(key)
      if (governanceKey(policy.scope, item.experienceRef) !== key) throw new Error('Revision changed')
      const verdict = checkRevision({
        scope: policy.scope, subject: item.experienceRef.experienceId, revision: item.experienceRef.revision,
        digest: item.experienceRef.digest, content: canonicalJson(item.sections),
      }, receipts, Date.now())
      let admission: Admission = 'shadow'
      try {
        admission = transferAdmission(blocks, policy.values)
      } finally {
        // Invalid exposure IDs must not leave an older admission open.
        policy.ledger.review(key, verdict, admission)
      }
      if (verdict !== 'matched' || !policy.ledger.reserve(policy.exposureId, key, policy.maximumLoss))
        throw new Error('Governed injection refused: ' + verdict + ' / ' + admission)
      return input.inject(payload)
    },
  })
}

export class ContextBudgetExceededError extends Error {
  readonly code = 'AEXP_CONTEXT_BUDGET_EXCEEDED'

  constructor(message: string) {
    super(message)
    this.name = 'ContextBudgetExceededError'
  }
}

function bytes(value: unknown): number {
  return Buffer.byteLength(canonicalJson(value), 'utf8')
}

function revisionReceipts(result: InjectionResult, digests: string[]) {
  if (result.byDigest === undefined) {
    if (digests.length !== 1) throw new Error('Multiple revisions require injection receipts byDigest')
    return new Map<string, RevisionInjectionReceipt>([[digests[0]!, result]])
  }
  if (!result.byDigest || typeof result.byDigest !== 'object' || Array.isArray(result.byDigest) ||
      result.injectedSections !== undefined || result.actualTokens !== undefined) {
    throw new Error('Expected only per-revision injection receipts byDigest')
  }
  const receipts = new Map(Object.entries(result.byDigest))
  for (const [digest, receipt] of receipts) {
    if (!digests.includes(digest)) throw new Error('injector reported a revision outside the Context Plan')
    if (!receipt) throw new Error('Missing revision injection receipt')
  }
  return receipts
}

export async function injectContextPlan(input: InjectionInput): Promise<ContextInjectionObservation[]> {
  // Keep the requested scope and budgets stable across asynchronous adapters.
  const plan = structuredClone(input.plan)
  const digests = plan.selections.map(s => s.experienceRef.digest)
  if (digests.length === 0) return []
  if (new Set(digests).size !== digests.length) throw new Error('Duplicate revision digest in Context Plan')
  if (digests.length > Math.min(plan.totalBudget.maxExperiences ?? 3, 3))
    throw new ContextBudgetExceededError('Context Plan card budget exceeded')
  const payload: Array<{ experienceRef: ExperienceRevisionRef; sections: JsonRecord }> = []
  const adopting = plan.extensions?.['https://aen.dev/extensions/aen/context-purpose'] === 'adopt'
  let totalBytes = 0
  let totalEstimatedTokens = 0
  for (const selection of plan.selections) {
    const expected = new Set<string>(selection.sections)
    if (!expected.size || expected.size !== selection.sections.length ||
        selection.sections.some(key => !['card', 'recipe', 'cases', 'evidence'].includes(key)) ||
        (selection.requiredNegativeCase && !expected.has('cases'))) {
      throw new Error('Invalid Context Plan sections')
    }
    const read = await input.source.read({ ...selection.experienceRef }, [...selection.sections])
    if (
      read.experienceRef.experienceId !== selection.experienceRef.experienceId ||
      read.experienceRef.revision !== selection.experienceRef.revision ||
      read.experienceRef.digest !== selection.experienceRef.digest
    ) throw new Error('resource read returned a different immutable Experience revision')
    if (Object.keys(read.sections).some(key => !expected.has(key))) {
      throw new Error('resource read returned unplanned sections')
    }
    for (const section of expected) {
      if (!Object.hasOwn(read.sections, section) || read.sections[section] == null)
        throw new Error(`resource read omitted required section without a plan change: ${section}`)
    }
    if (selection.requiredNegativeCase && (!Array.isArray(read.sections.cases) ||
        !read.sections.cases.some(pair => typeof pair?.negative?.outcomeSummary === 'string' &&
          pair.negative.outcomeSummary.trim()))) {
      throw new Error('resource read lacks the required negative case')
    }
    // Private safety labels can change after search without changing the
    // immutable revision. A fresh veto invalidates the pending delivery.
    const labels = (read.sections.card as JsonRecord | undefined)?.safetyLabels
    if (Array.isArray(labels) && (labels.includes('local-rollback-or-harm') || labels.includes('local-retest-required') ||
        (adopting && labels.includes('unverified')))) {
      throw new Error('Experience requires review before injection')
    }
    const sectionBytes = bytes(read.sections)
    const estimate = Math.ceil(sectionBytes / 4)
    if (estimate > selection.maxEstimatedTokens) {
      throw new ContextBudgetExceededError(`Experience ${selection.experienceRef.digest} exceeds its planned token budget`)
    }
    totalBytes += sectionBytes
    totalEstimatedTokens += estimate
    if (plan.totalBudget.maxBytes !== undefined && totalBytes > plan.totalBudget.maxBytes) {
      throw new ContextBudgetExceededError('Context Plan byte budget exceeded')
    }
    if (totalEstimatedTokens > plan.totalBudget.estimatedMaxTokens) {
      throw new ContextBudgetExceededError('Context Plan token budget exceeded')
    }
    // Snapshot the fetched content before the next read or the host callback.
    payload.push({ experienceRef: selection.experienceRef, sections: structuredClone(read.sections) })
  }
  const result = await input.inject(structuredClone(payload))
  const receipts = revisionReceipts(result, digests)
  const now = input.now ?? new Date().toISOString()
  // Independent deliveries may share a millisecond. An explicit timestamp
  // preserves the deterministic replay format used by offline evaluations.
  const delivery = input.now === undefined ? randomUUID() : undefined
  const observations = payload.map((item, index) => {
    const selection = plan.selections[index]!
    const { injectedSections, actualTokens } = receipts.get(item.experienceRef.digest) ?? { injectedSections: [] }
    const allowed = new Set<string>(selection.sections)
    if (!Array.isArray(injectedSections) || injectedSections.some(section => !allowed.has(section)) ||
        new Set(injectedSections).size !== injectedSections.length) {
      throw new Error('injector reported duplicate or unplanned sections for a revision')
    }
    if (selection.requiredNegativeCase && injectedSections.length && !injectedSections.includes('cases')) {
      throw new Error('injector omitted required negative cases')
    }
    if (actualTokens !== undefined && (!Number.isSafeInteger(actualTokens) || actualTokens < 0 ||
        (injectedSections.length === 0 && actualTokens !== 0))) throw new Error('Invalid per-revision token count')
    const delivered = Object.fromEntries(injectedSections.map(section => [section, item.sections[section]]))
    const contentDigests = selection.sections.map((section) => sha256(canonicalJson(item.sections[section])))
    return finalizeProtocolObject<ContextInjectionObservation>({
      protocolVersion: '0.1',
      objectType: 'context_injection_observation',
      injectionId: `urn:aen:context-injection:${sha256(canonicalJson({ plan: plan.digest, experience: selection.experienceRef.digest, contentDigests, injectedSections, delivery })).slice(7, 31)}`,
      planId: plan.planId,
      experienceRef: selection.experienceRef,
      fetchedSections: selection.sections,
      injectedSections: [...injectedSections],
      contentDigests,
      estimatedTokens: injectedSections.length === 0 ? 0 : Math.ceil(bytes(delivered) / 4),
      ...(actualTokens === undefined ? {} : { actualTokens }),
      ...(result.effectiveSurfaceDigest === undefined ? {} : { effectiveSurfaceDigest: result.effectiveSurfaceDigest }),
      createdAt: now,
    })
  })
  for (const observation of observations) await input.record(observation)
  return observations
}
