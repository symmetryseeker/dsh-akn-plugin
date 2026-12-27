import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { disputedReplicaKeys, filterUniqueAssignments, planDemand, resolveMissingFact, supportsLookup } from '../../../packages/client/src/demand.ts'
import { chooseCorroboratedValue } from '../../../packages/client/src/consensus.ts'

const peers = ['0', '1', '2', '3']
export const protocols = [
  { name: 'local', transport: 'none' },
  { name: 'push', transport: 'push' },
  { name: 'directory', transport: 'directory' },
  { name: 'latest', transport: 'probe', rule: 'latest' },
  { name: 'origins', transport: 'probe', rule: 'origins' },
  { name: 'pull', transport: 'probe' },
  ...[1, 2, 3].map(k => ({ name: 'agree' + (k + 1), transport: 'probe', minPeers: k })),
  { name: 'unique3', transport: 'probe', minPeers: 2, unique: true },
]

function exported(scope, facts, fault) {
  const rows = facts.map(x => ({ ...x, scope, upstream: x.evidence, verified: true, withdrawn: false }))
  const affected = rows.filter(x => x.subject === fault.subject).sort((a,b) => a.peer.localeCompare(b.peer))
  if (fault.type === 'clean') return rows
  if (fault.type === 'swap') {
    const [a, b] = fault.subject
    const first = rows.find(x => x.subject === a).value
    const second = rows.find(x => x.subject === b).value
    for (const x of rows) {
      if (x.subject === a) x.value = second
      if (x.subject === b) x.value = first
    }
    return rows
  }
  assert.equal(affected.length, 2)
  const chosen = affected[fault.index]
  if (fault.type === 'withdraw') chosen.withdrawn = true
  else if (fault.type === 'single') chosen.value = String(Number(chosen.value) % 4 + 1)
  else {
    assert.ok(['linked','hidden'].includes(fault.type))
    for (const x of affected) {
      x.value = String(Number(x.value) % 4 + 1)
      if (fault.type === 'linked') x.upstream = affected[0].evidence
    }
  }
  // The original digest identifies the stored packet. Faults are introduced
  // after read-back as an incorrect exported claim, not a forged MCP receipt.
  return rows
}

function accept(rule, scope, subject, inbox) {
  if (!subject) return null
  const forKey = inbox.filter(x => x.subject === subject && x.scope === scope)
  if (rule === 'latest') return forKey.filter(x => !x.withdrawn).at(-1)?.value ?? null
  const z = rule === 'origins'
    ? chooseCorroboratedValue(scope, subject, forKey.map(x => ({ ...x, origin: x.peer })))
    : resolveMissingFact(scope, subject, forKey)
  return z.decision === 'use' ? z.value : null
}

// One cold batch per authorized partition. No true component labels are used
// in either the transport planner or the receiver's admission decision.
export function route({scope, facts, tickets}, protocol, fault) {
  const {transport, minPeers = 0, rule} = protocol
  const traffic = { messages: 0, bytes: 0, records: 0, votes: 0, asks: 0, notices: 0 }
  function send(from, to, kind, body) {
    const wire = JSON.stringify({scope, from, to, kind, body})
    traffic.messages++
    traffic.bytes += Buffer.byteLength(wire, 'utf8')
    traffic[kind] += kind === 'records' ? (body.rows ?? body).length : 1
    return JSON.parse(wire).body
  }
  const offers = exported(scope, facts, fault)
  const owned = peer => offers.filter(x => x.peer === peer)
  const predictions = peer => tickets.map(t => ({
    peer, task: t.item, subject: t.answers[Number(peer)], scope
  }))
  const decisions = []
  const compact = new Map()
  const disputes = new Map()
  if (protocol.compact) {
    // The partition has a fixed replica roster. Only co-holders compare
    // claims. The ordered ticket list is bound to every batch of predictions.
    const tasks = tickets.map(t => t.item)
    const batch = createHash('sha256').update(JSON.stringify([scope,tasks])).digest('hex')
    for (const self of peers) {
      const local = new Map(facts.filter(x => x.peer === self).map(x => [x.subject, x.value]))
      const flags = new Set()
      const received = []
      for (const peer of peers.filter(x => x !== self)) {
        const expected = facts.filter(x => x.peer === peer && local.has(x.subject)).map(x => x.subject)
        const body = {batch, choices: predictions(peer).map(p => p.subject || '-').join('')}
        if (protocol.challenge) {
          // Fault split: a provider shows different claims to witnesses and consumers.
          const claims = fault.split ? facts.filter(x => x.peer === peer) : owned(peer)
          body.copies = claims.filter(x => expected.includes(x.subject) && !x.withdrawn)
            .map(x => [x.subject,x.value])
        }
        const frame = send(peer, self, 'votes', body)
        assert.ok(frame.batch === batch && frame.choices.length === tasks.length && /^[ABCD-]+$/.test(frame.choices))
        tasks.forEach((task,i) => received.push({peer, scope, task, subject:frame.choices[i] === '-' ? '' : frame.choices[i]}))
        if (protocol.challenge) {
          for (const key of disputedReplicaKeys(local,expected,new Map(frame.copies))) flags.add(key)
        }
      }
      compact.set(self,received)
      disputes.set(self,flags)
    }
  }
  for (const self of peers) {
    const near = peers.filter(x => x !== self)
    const local = new Map(facts.filter(x => x.peer === self).map(x => [x.subject, x.value]))
    const votes = compact.get(self) ?? (minPeers ? near.flatMap(peer => send(peer, self, 'votes', predictions(peer))) : [])
    const own = predictions(self)
    const approved = own.filter(p => supportsLookup(p, votes, minPeers))
    const inbox = []
    const blocked = new Set()
    if (transport === 'push') {
      for (const peer of near) inbox.push(...send(peer, self, 'records', owned(peer)))
    } else if (transport !== 'none') {
      const catalog = transport === 'directory' ? new Map(near.map(peer =>
        [peer, send(peer, self, 'notices', owned(peer).map(x => x.subject))])) : undefined
      const misses = approved.filter(p => !local.has(p.subject)).map(p => p.subject)
      const subjectsToCheck = protocol.unique && misses.length ? [...'ABCD'] : misses
      const requests = planDemand(new Set(local.keys()), subjectsToCheck, near, catalog)
      for (const {peer, subjects} of requests) {
        const keys = send(self, peer, 'asks', subjects)
        const results = owned(peer).filter(x => keys.includes(x.subject))
        // An empty response is a real frame and charged even for a miss.
        if (protocol.challenge) {
          const veto = keys.filter(k => disputes.get(peer).has(k))
          const reply = send(peer, self, 'records', {rows:results, veto})
          reply.veto.forEach(k => blocked.add(k))
          inbox.push(...reply.rows)
        } else inbox.push(...send(peer, self, 'records', results))
      }
    }
    const remote = new Map()
    for (const subject of new Set(inbox.map(x => x.subject))) {
      const v = accept(rule, scope, subject, inbox)
      if (v !== null && !blocked.has(subject)) remote.set(subject, v)
    }
    const allowed = protocol.unique ? filterUniqueAssignments(local, remote) : remote
    for (const p of own) {
      const resident = local.has(p.subject)
      const action = local.get(p.subject) ?? (approved.includes(p) ? allowed.get(p.subject) ?? null : null)
      decisions.push({peer: self, item: p.task, predicted: p.subject, action, resident})
    }
  }
  return { decisions, traffic }
}
