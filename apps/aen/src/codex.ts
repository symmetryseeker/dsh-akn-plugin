#!/usr/bin/env node
import { Command } from 'commander'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { LOCAL_NOTES, LocalEvidenceStore, searchLocalExperiences } from '@aen/local-store'
import { decideReuse, LocalStoreExperienceSource } from '@aen/client'
import { canonicalJson, sha256, type ExperienceCard, type ExperienceRevision, type FeedbackEvent, type SearchRequest } from '@aen/protocol'
import { ABS_PROFILES } from '@aen/evaluation'
import { createAenMcpServer } from '../../mcp/src/server.js'
import { draftInput, recordNote } from './notes.js'
import { defaultStore } from './paths.js'
import { registerLearnTool } from './learn.js'
import { PeerReader } from './peer.js'
import { LocalAttempt } from './acceptance.js'
import { hasPriorInjection, saveFeedback } from './outcomes.js'

// No network or automatic learning unless configured by the operator.
const options = new Command().name('aen-codex').option('--store <file>', 'Private SQLite store',defaultStore)
  .option('--learn', 'Allow drafting from structured completion events')
  .option('--peer <invitation>', 'Allow authorized one-hop help on request, unmet checks or a failed local retry')
  .parse().opts()
const store = new LocalEvidenceStore(options.store)
process.once('exit', () => store.close())
const local = new LocalStoreExperienceSource(store)
const peer = options.peer ? new PeerReader(store, options.peer) : undefined
const attempt = new LocalAttempt()
function approved(digest: string) {
  return store.getExperienceReview(digest)?.state === 'approved_private' &&
    store.inspect(digest)?.object.namespace === LOCAL_NOTES
}
function localCards(request: SearchRequest, intent?: string, eligible?: (e: ExperienceRevision) => boolean) {
  return searchLocalExperiences(store, { ...request, policy: { ...request.policy, visibility: ['private'] } },
    new Date(), e => approved(e.digest) && (!eligible || eligible(e)), intent)
    .cards.map(c => ({ ...c, availableSections: ['card','recipe'] }))
}
async function validateLocal(event: FeedbackEvent) {
  const ref = await local.resolveRevision(event.experienceRef.experienceId, event.experienceRef.revision)
  if (!approved(ref.digest) || ref.digest !== event.experienceRef.digest) throw new Error('Feedback requires an approved note')
}
const server = createAenMcpServer({
  search: async request => localCards(request),
  async searchTask(request, { abstractIntent, allowPeer, peerNeed, peerBudget, retry }) {
    peer?.beginTask()
    const task = attempt.start(request, abstractIntent, peerBudget, retry)
    const usableCard = (card: ExperienceCard) => !['reject', 'abstain'].includes(
      decideReuse(card, retry?.checksByDigest[card.digest]).decision)
    // Evaluate exact passed revisions before filling the remaining slots. A
    // host check neither restores a withdrawn revision nor upgrades its H0.
    const passed = task.passed.size ? localCards(request, abstractIntent,
      e => task.passed.has(e.digest) && task.eligible(e)).filter(usableCard) : []
    const cards = passed.length === task.maxCards ? passed : [
      ...passed, ...localCards(request, abstractIntent, e => !task.passed.has(e.digest) && task.eligible(e)),
    ].slice(0, task.maxCards)
    const usable = cards.filter(usableCard)
    const peerDecision = peer && task.peerDecision(usable.length > 0, allowPeer, peerNeed)
    if (!peer || !peerDecision?.lookup) {
      return { route: 'local', cards, ...(peerDecision && { peerDecision }), ...task.remember(usable.map(card => card.digest)) }
    }
    const result = await peer.search({ ...request, policy: { ...request.policy, visibility: ['private'] } },
      abstractIntent, task.failed)
    return { route: result.route, peerDecision, cards: [...result.cards, ...cards].slice(0, task.maxCards) }
  },
  async resolveRevision(id, revision) {
    if (peer && id.startsWith('urn:aen:peer:')) return peer.resolve(id, revision)
    const ref = await local.resolveRevision(id, revision)
    if (!approved(ref.digest)) throw new Error('Not an approved local note')
    return ref
  },
  async read(ref, sections) {
    if (peer && ref.experienceId.startsWith('urn:aen:peer:')) return peer.read(ref, sections)
    if (!approved(ref.digest) || sections.some(s => !['card','recipe'].includes(s))) throw new Error('Section unavailable')
    const result = await local.read(ref, sections)
    const localWarnings = store.localNoteWarnings(store.getByDigest(ref.digest) as ExperienceRevision)
    return { ...result, provenance: { ...result.provenance, localWarnings } }
  },
  async readObject() { throw new Error('The local Codex profile does not expose host manifests') },
  async feedback(event) {
    await validateLocal(event)
    await local.feedback(event)
  },
  async recordFeedback(event, share, injection) {
    const ref = event.experienceRef
    const fromPeer = ref.experienceId.startsWith('urn:aen:peer:')
    // A negative follow-up can outlive its invitation, process or approval.
    // Historical evidence grants no read, new injection or outbound permission.
    if (!share && !injection && (event.decision === 'rolled_back' || event.outcome === 'harmful') &&
        ((fromPeer && store.hasPeerRead(sha256(canonicalJson(ref)))) || hasPriorInjection(store, event))) {
      return { ...saveFeedback(store, event), delivery: 'local' }
    }
    if (fromPeer) {
      if (!peer) throw new Error('No authorized peer match')
      return peer.feedback(event, share, injection)
    }
    if (share) throw new Error('A local note has no peer recipient')
    await validateLocal(event)
    if (injection) {
      const parts = injection.fetchedSections
      if (parts.some(k => !['card','recipe'].includes(k))) throw new Error('Unsupported note section')
      const { sections } = await local.read(event.experienceRef, parts)
      if (parts.some((k,i) => sha256(canonicalJson(sections[k])) !== injection.contentDigests[i])) {
        throw new Error('Receipt differs from the local note')
      }
    }
    return { ...saveFeedback(store, event, injection), delivery: 'local' }
  },
}, { localNotes: true, peer: !!peer })
if (options.learn) registerLearnTool(server, store)
server.registerTool('experience_draft', {
  title: 'Save a private AEN draft',
  description: 'Only when explicitly asked to remember a reusable lesson. Write a short de-identified H0 note for operator review. Supply family, title, strategy and avoid. To edit only title or tags, supply supersedes and just those changes. Never copy a prompt, path, identifier, credential, source text or transcript. No publication or automatic approval. Families: ' + ABS_PROFILES.map(p => p[1]).join(', '),
  inputSchema: draftInput,
}, async input => ({
  content: [{ type: 'text', text: JSON.stringify({ digest: recordNote(store,input), requiresLocalReview: true }) }],
}))
server.registerResource('abs-profiles', 'aexp://benchmarks/profiles', {
  title: 'ABS 0.1 benchmark profiles', mimeType: 'application/json',
}, async uri => ({ contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(
  ABS_PROFILES.map(([id,family,grader,required]) => ({ id,family,grader,required }))) }] }))
await server.connect(new StdioServerTransport())
