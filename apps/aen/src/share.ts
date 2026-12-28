import { randomBytes } from 'node:crypto'
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage } from 'node:http'
import { once } from 'node:events'
import type { Command } from 'commander'
import { LOCAL_NOTES, localExperienceCard, LocalEvidenceStore } from '@aen/local-store'
import { createFeedbackEvent } from '@aen/client'
import { canonicalJson, type ExperienceRevision } from '@aen/protocol'
import { peerRef, project, signal } from './peer-wire.js'

function approved(store: LocalEvidenceStore, digest: string) {
  const inspected = store.inspect(digest)
  if (!inspected || inspected.summary.digest !== digest || inspected.object.namespace !== LOCAL_NOTES ||
      inspected.object.objectType !== 'experience_revision') throw new Error('Expected an exact private note digest')
  const e = inspected.object as ExperienceRevision
  const review = store.listExperienceReviewEvents(digest).at(-1)
  if (review?.state !== 'approved_private' || e.governance.visibility !== 'private') throw new Error('Approval required')
  // Recheck disposal, expiry, supersession, revocations, harm and missing
  // declarations even on a resource read through an already issued invitation.
  localExperienceCard(store, digest, {
    task: { taxonomy: e.applicability.taskFamilies, riskClass: e.task.riskClass },
    context: { capabilities: e.applicability.requiredCapabilities ?? [] },
  })
  return { lesson: project(e), epoch: review.eventId, ref: { experienceId: e.experienceId, revision: e.revision, digest: e.digest } }
}

async function receive(request: IncomingMessage) {
  let body = ''
  request.setEncoding('utf8')
  for await (const part of request) {
    body += part
    if (body.length > 256) throw new Error('Invalid receipt size')
  }
  return signal.parse(JSON.parse(body))
}

async function serve(store: LocalEvidenceStore, digest: string, file: string, seconds: number, stopOnEof: boolean) {
  const { lesson, ref, epoch } = approved(store, digest)
  const token = randomBytes(32).toString('hex')
  const expires = Date.now() + seconds * 1000
  const server = createServer({ requestTimeout: 5000, headersTimeout: 5000 }, async (req, res) => {
    const reply = (status: number, body?: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      res.end(body === undefined ? '' : canonicalJson(body))
    }
    if (req.headers.authorization !== 'Bearer ' + token || req.method !== 'POST' ||
        (req.url !== '/lesson' && req.url !== '/feedback')) return reply(403)
    try {
      const receipt = req.url === '/feedback' ? await receive(req) : undefined
      if (Date.now() >= expires || approved(store, digest).epoch !== epoch) return reply(410)
      if (!receipt) return reply(200, lesson)
      // A peer signal is not a host injection receipt or trusted local feedback.
      const event = createFeedbackEvent({
        experienceRef: ref, decision: receipt.rolledBack ? 'rolled_back' : 'viewed',
        outcome: receipt.outcome, sharingScope: 'team', reasonCodes: ['peer-reported'],
      })
      store.putBatch({ objects: [{ object: event, role: 'peer_signal' }] })
      reply(200, { accepted: true })
    } catch { reply(410) }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Expected a loopback port')
  const invitation = canonicalJson({ port: address.port, token, expires, digest: peerRef(lesson).digest })
  const stop = () => { server.close(); server.closeAllConnections() }
  const timer = setTimeout(stop, seconds * 1000)
  try {
    writeFileSync(file, invitation, { mode: 0o600, flag: 'wx' })
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
    // A supervising process can close its pipe without forcibly terminating a
    // Windows child and bypassing the invitation cleanup below.
    if (stopOnEof) {
      process.stdin.once('end', stop)
      process.stdin.resume()
    }
    console.log(JSON.stringify({ ready: true, expires, projection: peerRef(lesson) }))
    await once(server, 'close')
  } finally {
    clearTimeout(timer)
    process.off('SIGINT', stop)
    process.off('SIGTERM', stop)
    if (stopOnEof) {
      process.stdin.off('end', stop)
      process.stdin.pause()
    }
    if (server.listening) stop()
    try { if (readFileSync(file, 'utf8') === invitation) unlinkSync(file) } catch { /* already removed */ }
  }
}

export function registerShareCommand(program: Command) {
  program.command('share <digest>').description('Preview a single reviewed lesson or serve it to an invited local peer')
    .option('--invite <file>', 'New private invitation file for the receiver')
    .option('--consent', 'I reviewed the projection and authorize this one-hop share')
    .option('--ttl <seconds>', 'Lifetime in seconds, maximum 3600', '900')
    .option('--stop-on-eof', 'End the invitation when a supervising process closes stdin', false)
    .action(async (digest, options) => {
      const store = new LocalEvidenceStore(program.opts().store)
      try {
        if (!options.invite && !options.consent) {
          console.log(JSON.stringify({ preview: approved(store, digest).lesson, shared: false }, null, 2))
          return
        }
        if (!options.invite || !options.consent) throw new Error('Sharing requires --invite and --consent')
        const ttl = Number(options.ttl)
        if (!Number.isSafeInteger(ttl) || ttl < 1 || ttl > 3600) throw new Error('Invalid invitation lifetime')
        await serve(store, digest, options.invite, ttl, options.stopOnEof)
      } finally { store.close() }
    })
}
