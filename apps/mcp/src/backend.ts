import {
  HubHttpExperienceSource,
  HubResponseError,
  LocalStoreExperienceSource,
  type ExperienceRevisionRef,
} from '@aen/client'
import { LOCAL_NOTES, LocalEvidenceStore, searchLocalExperiences } from '@aen/local-store'
import { validateApiPayload, type ExperienceRevision, type FeedbackEvent, type JsonRecord, type SearchRequest } from '@aen/protocol'
import type { McpExperienceBackend, TaskSearchResult } from './server.js'

type RemoteBackend = Pick<
  HubHttpExperienceSource,
  'search' | 'read' | 'resolveRevision' | 'readObject'
>

export interface LocalFallbackBackendOptions {
  hubUrl?: string
  remote?: RemoteBackend
  warn?: (message: string) => void
}

/**
 * The public Hub is an optional discovery accelerator. Immutable reads fall
 * back only to an exact local ref/digest, and feedback is always local.
 */
export function createLocalFallbackBackend(
  store: LocalEvidenceStore,
  options: LocalFallbackBackendOptions = {},
): McpExperienceBackend {
  const local = new LocalStoreExperienceSource(store)
  const remote = options.remote ?? (
    options.hubUrl === undefined || options.hubUrl.length === 0
      ? undefined
      : new HubHttpExperienceSource(options.hubUrl)
  )
  const warn = options.warn ?? (() => {})
  const denied = new Map<string, HubResponseError>()
  const key = (id: string, revision: number) => JSON.stringify([id, revision])
  // The Hub remains authoritative for public copies. A locally cached
  // public revision must not bypass a remote withdrawal after discovery.
  function privateRevision(id: string, revision: number) {
    if (id.startsWith('urn:aen:note:')) return true
    const match = store.listObjects('experience_revision').find(s => s.refId === id && s.revision === revision)
    return !!match && (store.getByDigest(match.digest) as ExperienceRevision).governance.visibility !== 'public'
  }

  function localCards(request: SearchRequest, intent?: string) {
    return searchLocalExperiences(store, {
      ...request, policy: { ...request.policy, visibility: remote ? ['private', 'team'] : ['private', 'team', 'public'] },
    }, new Date(), e => {
      if (e.namespace !== LOCAL_NOTES) return true
      return store.getExperienceReview(e.digest)?.state === 'approved_private'
    }, intent).cards
  }

  // A local query, paths, constraints, acceptance criteria and host fingerprints
  // must never be forwarded just because a Hub was configured.
  async function searchTask(request: SearchRequest, intent?: string): Promise<TaskSearchResult> {
    const cards = localCards(request, intent)
    if (!remote || !intent || cards.some(c => ['compatible','exact'].includes(c.compatibility) &&
      !c.contestedClaimIds?.length)) return { cards, route: 'local' }
    if ([intent, ...request.task?.taxonomy ?? []].some(value =>
      /:\/\/|[\\/]|[\r\n]|(?:^|\s)(?:user|assistant|developer|system|tool)\s*[:：]/iu.test(value))) {
      return { cards, route: 'blocked' }
    }
    const limit = request.responseBudget?.maxCards ?? 3
    const risk = request.task?.riskClass
    const result = await fallback('search', () => remote.search({
      query: intent,
      task: { ...(request.task?.taxonomy && { taxonomy: request.task.taxonomy }), ...(risk && { riskClass: risk }) },
      policy: { visibility: ['public'], ...(risk && { maxRiskClass: risk }) },
      responseBudget: { maxCards: limit }, limit,
    }), async () => undefined)
    if (!result) return { cards, route: 'unavailable' }
    const seen = new Set(cards.map(c => c.digest))
    const found = result.slice(0, limit).filter(c => {
      if (!validateApiPayload('experience_card', c).ok || seen.has(c.digest) || store.hasAdverseLocalFeedback(c) ||
          privateRevision(c.experienceId, c.revision) || denied.has(key(c.experienceId,c.revision)) ||
          c.compatibility === 'incompatible') return false
      seen.add(c.digest)
      return true
    })
    return { cards: [...found, ...cards].slice(0, limit), route: 'hub' }
  }

  async function fallback<T>(
    operation: string,
    remoteCall: (() => Promise<T>) | undefined,
    localCall: () => Promise<T>,
    subject?: string,
  ): Promise<T> {
    if (remoteCall === undefined) return localCall()
    try {
      return await remoteCall()
    } catch (error) {
      // A definitive rejection or tombstone is not a network outage.
      if (error instanceof HubResponseError && error.status < 500) {
        if (subject && [403,404,410].includes(error.status)) denied.set(subject, error)
        throw error
      }
      // A later transport failure cannot revive a known denied revision.
      if (subject && denied.has(subject)) throw denied.get(subject)
      if (error instanceof SyntaxError || (error instanceof Error && error.name === 'AbortError')) throw error
      const message = error instanceof Error ? error.message : String(error)
      warn(`AEN Hub ${operation} unavailable; using exact local store fallback: ${message}`)
      return localCall()
    }
  }

  return {
    search: async request => localCards(request),
    searchTask: (request, options) => searchTask(request, options.abstractIntent),
    read: async (ref: ExperienceRevisionRef, sections: string[]) => {
      if (ref.experienceId.startsWith('urn:aen:note:') &&
          store.getExperienceReview(ref.digest)?.state !== 'approved_private') throw new Error('Local note unavailable')
      if (privateRevision(ref.experienceId, ref.revision)) return local.read(ref, sections)
      return fallback(
        'read',
        remote === undefined ? undefined : () => remote.read(ref, sections),
        () => local.read(ref, sections),
        key(ref.experienceId, ref.revision),
      )
    },
    resolveRevision: async (experienceId: string, revision: number) => {
      if (privateRevision(experienceId, revision)) {
        return local.resolveRevision(experienceId, revision)
      }
      return fallback(
        'revision resolution',
        remote === undefined ? undefined : () => remote.resolveRevision(experienceId, revision),
        () => local.resolveRevision(experienceId, revision),
        key(experienceId, revision),
      )
    },
    readObject: async (digest: string): Promise<JsonRecord> => fallback(
      'object read',
      remote === undefined ? undefined : () => remote.readObject(digest),
      () => local.readObject(digest),
    ),
    feedback: async (event: FeedbackEvent) => local.feedback(event),
  }
}
