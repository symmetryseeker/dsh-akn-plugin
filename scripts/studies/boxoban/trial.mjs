import assert from 'node:assert/strict'
import { solve } from './search.mjs'
import { replay } from './verify-path.mjs'
import { openChannel } from './channel.mjs'

export const denominator = 512000

export function costUnits(expanded, read, subscribed) {
  assert.ok(Number.isInteger(expanded) && expanded >= 0 && expanded <= 512)
  assert.equal(typeof read, 'boolean')
  assert.equal(typeof subscribed, 'boolean')
  return 512 + 10 * expanded + 1536 * Number(read) + 512 * Number(subscribed)
}

// Only a verified reference can select the pre-installed heuristic. Never
// interpret an instruction from the evidence as executable code.
export function runTrial(rows, rule, plan, capsule, opportunityId, arm) {
  let channel, packet = null
  try {
    const search = solve(rows, rule, {
      start(risk) {
        channel = openChannel(plan, capsule, opportunityId, arm, risk)
        return channel.offered
      },
      read() {
        assert.equal(packet, null)
        packet = channel.read()
        assert.equal(packet.content.provenance.purpose, 'verify')
        assert.equal(packet.content.provenance.untrusted, true)
        assert.equal(packet.content.experienceRef.digest, plan.revisionDigest)
        assert.equal(packet.content.sections.card.claim.claimId, plan.claimId)
        assert.ok(packet.bytes <= 16384 && Math.ceil(packet.bytes / 4) <= 4096)
        assert.equal(packet.request === null, channel.offered)
        return plan.claimId
      },
    })
    assert.equal(search.readAt !== null, packet !== null)
    const grade = replay(rows, search.moves)
    assert.ok(grade.pushes <= search.expanded)
    const { assignment, decisionDigest } = channel
    return {
      search, grade, assignment, decisionDigest, packet,
      cost: costUnits(search.expanded, !!packet, arm === 'push'),
    }
  } finally { channel?.close() }
}
