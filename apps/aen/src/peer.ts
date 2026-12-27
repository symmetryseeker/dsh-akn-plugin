import { readFileSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { LocalEvidenceStore, noteStrategyKey, searchLocalExperiences } from '@aen/local-store'
import {
  canonicalJson, cardSection, sectionTokens, sha256, type ContextInjectionObservation,
  type ExperienceRevision, type FeedbackEvent, type JsonRecord, type SearchRequest,
} from '@aen/protocol'
import type { ExperienceRevisionRef, ExperienceSectionRead } from '@aen/client'
import type { TaskSearchResult } from '../../mcp/src/server.js'
import { checkedLesson, invitation, peerRef, type Lesson } from './peer-wire.js'
import { recordNote } from './notes.js'
import { saveFeedback } from './outcomes.js'
import { coversAcceptance } from './acceptance.js'

class Withdrawn extends Error {}
class Blocked extends Error {}

// No arbitrary URLs, redirects or query text. Only the two fixed operations
// use the invitation, and the receiver evaluates applicability itself.
function exchange(file: string, path: '/lesson' | '/feedback', body = '', expected?: string) {
  const grant = invitation.parse(JSON.parse(readFileSync(file, 'utf8')))
  if (expected && grant.digest !== expected) throw new Blocked()
  if (grant.expires <= Date.now()) throw new Withdrawn()
  return new Promise<{ digest: string, value: unknown }>((resolve, reject) => {
    const req = httpRequest({
      hostname: '127.0.0.1', port: grant.port, method: 'POST', path,
      headers: { authorization: 'Bearer ' + grant.token, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(2000), agent: false,
    }, response => {
      let data = ''
      response.setEncoding('utf8')
      response.on('error', reject)
      response.on('data', piece => {
        data += piece
        if (data.length > 32768) response.destroy(new Error('Invalid peer response size'))
      })
      response.on('end', () => {
        if (response.statusCode === 410 || response.statusCode === 403) return reject(new Withdrawn())
        if (response.statusCode !== 200) return reject(new Error('Peer unavailable'))
        try { resolve({ digest: grant.digest, value: JSON.parse(data) }) } catch (error) { reject(error) }
      })
    })
    req.on('error', reject)
    req.end(body)
  })
}

function failure(error: unknown) {
  return error instanceof Withdrawn ? 'withdrawn' : error instanceof Blocked ? 'blocked' : 'unavailable'
}

// Use exactly the local eligibility and retrieval code. The disposable index
// and its temporary authoring records never enter the receiver's private store.
function match(lesson: Lesson, request: SearchRequest, intent?: string) {
  if (!coversAcceptance(request.task?.outputTraits, lesson.checks)) return
  const scratch = new LocalEvidenceStore(':memory:')
  try {
    const { checks, conditions, ...input } = lesson
    const digest = recordNote(scratch, input)
    const [card] = searchLocalExperiences(scratch, request, new Date(), undefined, intent).cards
    if (!card || card.compatibility === 'unknown' || card.contestedClaimIds?.length) return
    const e = scratch.inspect(digest)!.object as ExperienceRevision
    const recipe = e.recipe!
    recipe.checkpoints = checks.map((description,i) => ({ checkId: 'verify-' + i, description, required: true }))
    conditions.forEach((description,i) => recipe.preconditions.push({ checkId: 'condition-' + i, description, required: true }))
    const safetyLabels = [...card.safetyLabels, 'one-hop-peer', 'verify-before-use']
    const sections: JsonRecord = { card: { ...cardSection(e), safetyLabels }, recipe }
    return {
      card: {
        ...card, ...peerRef(lesson), safetyLabels, sourceSummary: 'Authorized one-hop peer · unverified H0',
        availableSections: Object.keys(sections),
        estimatedSectionTokens: Object.fromEntries(Object.entries(sections).map(([k,v]) => [k, sectionTokens(k,v)])),
      },
      sections,
    }
  } finally { scratch.close() }
}

/** Retain only the scoped reference and read receipts. Recheck the live
 * grant and local rollback history before every subsequent section read. */
export class PeerReader {
  #access?: { ref: ExperienceRevisionRef, scope: SearchRequest, read: Map<string,string>, task: number }
  #task = 0

  constructor(readonly store: LocalEvidenceStore, readonly file: string) {}

  // A prior successful search does not authorize reads for a different task.
  // Its receipt can still be used for delayed feedback or a rollback.
  beginTask() { this.#task++ }

  private async current(request: SearchRequest, intent?: string, expected?: string, failed?: ReadonlySet<string>) {
    const { value, digest } = await exchange(this.file, '/lesson', '', expected)
    const lesson = checkedLesson(value)
    const ref = peerRef(lesson)
    if (digest !== ref.digest) throw new Blocked()
    const key = noteStrategyKey(lesson)
    if (failed?.has(key)) throw new Blocked()
    const local = this.store.latestLocalNote(key, { preferReviewed: true })
    if (this.store.hasAdversePeerFeedback(key) || (local && (this.store.localNoteWarnings(local).length ||
        this.store.getExperienceReview(local.digest)?.state === 'rejected' || this.store.isSupersededNote(local)))) {
      throw new Blocked()
    }
    return match(lesson, request, intent)
  }

  async search(request: SearchRequest, intent?: string, failed?: ReadonlySet<string>): Promise<TaskSearchResult> {
    const task = this.#task
    try {
      const result = await this.current(request, intent, undefined, failed)
      if (task !== this.#task) throw new Blocked()
      if (!result) return { cards: [], route: 'peer' }
      const { experienceId, revision, digest } = result.card
      const read = this.#access?.ref.digest === digest ? this.#access.read : new Map<string,string>()
      const { query: _, ...scope } = request
      this.#access = { ref: { experienceId, revision, digest }, scope, read, task }
      return { cards: [result.card], route: 'peer' }
    } catch (error) { return { cards: [], route: failure(error) } }
  }

  resolve(id: string, revision: number) {
    const ref = this.#access?.ref
    if (!ref || ref.experienceId !== id || ref.revision !== revision) throw new Error('No authorized peer match')
    return ref
  }

  private access(ref: ExperienceRevisionRef) {
    if (ref.digest !== this.resolve(ref.experienceId, ref.revision).digest) throw new Error('Peer digest mismatch')
    return this.#access!
  }

  async read(ref: ExperienceRevisionRef, names: string[]): Promise<ExperienceSectionRead> {
    const access = this.access(ref)
    if (access.task !== this.#task) throw new Error('Repeat peer search for this task')
    const current = await this.current(access.scope, undefined, ref.digest).catch(() => undefined)
    if (access.task !== this.#task || current?.card.digest !== ref.digest ||
        names.some(k => !Object.hasOwn(current.sections,k))) {
      throw new Error('Peer permission or lesson no longer available')
    }
    const sections = Object.fromEntries(names.map(k => [k,current.sections[k]]))
    if (names.length) this.store.rememberPeerRead(sha256(canonicalJson(ref)))
    for (const key of names) access.read.set(key, sha256(canonicalJson(sections[key])))
    return { experienceRef: ref, sections, provenance: {
      source: 'peer', untrusted: true, contentDigest: sha256(canonicalJson(sections)),
    } }
  }

  async feedback(event: FeedbackEvent, share: boolean, injection?: ContextInjectionObservation) {
    const { read, ref } = this.access(event.experienceRef)
    if (injection && (injection.fetchedSections.length !== injection.contentDigests.length ||
        injection.fetchedSections.some((k,i) => read.get(k) !== injection.contentDigests[i]) ||
        injection.injectedSections.some(k => !injection.fetchedSections.includes(k)))) {
      throw new Error('Receipt does not match the peer sections read')
    }
    if (share && !read.size) throw new Error('Read the peer lesson before returning an outcome')
    const saved = saveFeedback(this.store, event, injection)
    if (!share || saved.duplicate) return { ...saved, delivery: 'local' }
    try {
      const result = await exchange(this.file, '/feedback', canonicalJson({
        outcome: event.outcome ?? 'unknown', rolledBack: event.decision === 'rolled_back',
      }), ref.digest)
      return { ...saved, delivery: (result.value as JsonRecord)?.accepted === true ? 'peer' : 'unavailable' }
    } catch (error) { return { ...saved, delivery: failure(error) } }
  }
}
