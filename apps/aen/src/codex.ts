#!/usr/bin/env node
import { Command } from 'commander'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { LOCAL_NOTES, LocalEvidenceStore, searchLocalExperiences } from '@aen/local-store'
import { LocalStoreExperienceSource } from '@aen/client'
import type { ExperienceRevision } from '@aen/protocol'
import { ABS_PROFILES } from '@aen/evaluation'
import { createAenMcpServer } from '../../mcp/src/server.js'
import { note, recordNote } from './notes.js'
import { defaultStore } from './paths.js'

// Codex is deliberately offline. Only an operator can make an authored note visible.
const options = new Command().name('aen-codex').option('--store <file>', 'Private SQLite store',defaultStore).parse().opts()
const store = new LocalEvidenceStore(options.store)
process.once('exit', () => store.close())
const local = new LocalStoreExperienceSource(store)
function approved(digest: string) {
  return store.getExperienceReview(digest)?.state === 'approved_private' &&
    store.inspect(digest)?.object.namespace === LOCAL_NOTES
}
const server = createAenMcpServer({
  async search(request) {
    return searchLocalExperiences(store, { ...request, policy: { ...request.policy, visibility: ['private'] } },
      new Date(), e => approved(e.digest)).cards.map(c => ({ ...c, availableSections: ['card','recipe'] }))
  },
  async resolveRevision(id, revision) {
    const ref = await local.resolveRevision(id, revision)
    if (!approved(ref.digest)) throw new Error('Not an approved local note')
    return ref
  },
  async read(ref, sections) {
    if (!approved(ref.digest) || sections.some(s => !['card','recipe'].includes(s))) throw new Error('Section unavailable')
    const result = await local.read(ref, sections)
    const localWarnings = store.localNoteWarnings(store.getByDigest(ref.digest) as ExperienceRevision)
    return { ...result, provenance: { ...result.provenance, localWarnings } }
  },
  async readObject() { throw new Error('The local Codex profile does not expose host manifests') },
  async feedback(event) {
    const ref = await local.resolveRevision(event.experienceRef.experienceId, event.experienceRef.revision)
    if (!approved(ref.digest) || ref.digest !== event.experienceRef.digest) throw new Error('Feedback requires an approved note')
    await local.feedback(event)
  },
}, { localNotes: true })
server.registerTool('experience_draft', {
  title: 'Save a private AEN draft',
  description: 'Only when explicitly asked to remember a reusable lesson. Write a short de-identified H0 note for operator review. Never copy a prompt, path, identifier, credential, source text or transcript. No publication or automatic approval. Families: ' + ABS_PROFILES.map(p => p[1]).join(', '),
  inputSchema: note.shape,
}, async input => ({
  content: [{ type: 'text', text: JSON.stringify({ digest: recordNote(store,input), requiresLocalReview: true }) }],
}))
server.registerResource('abs-profiles', 'aexp://benchmarks/profiles', {
  title: 'ABS 0.1 benchmark profiles', mimeType: 'application/json',
}, async uri => ({ contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(
  ABS_PROFILES.map(([id,family,grader,required]) => ({ id,family,grader,required }))) }] }))
await server.connect(new StdioServerTransport())
