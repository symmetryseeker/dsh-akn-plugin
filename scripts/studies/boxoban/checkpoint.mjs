import assert from 'node:assert/strict'
import { assessPairedRoute, auditStoredRecommendation, injectContextPlan } from '../../../dist/client.js'
import { clock, hash, LocalEvidenceStore, material } from './material.mjs'
import { denominator } from './trial.mjs'

// Attach only the sections actually fetched. The simulator checks a claim
// ID and enables local code. It never injects sections into a model prompt.
async function receipt(packet) {
  let used = false
  const [observation] = await injectContextPlan({
    plan: packet.plan, now: clock,
    source: { async read(ref) {
      assert.ok(!used)
      assert.deepEqual(ref, packet.content.experienceRef)
      used = true
      return packet.content
    } },
    async inject() { return { injectedSections: [] } },
    record() {},
  })
  assert.ok(used && observation.fetchedSections.length > 0)
  assert.deepEqual(observation.injectedSections, [])
  return observation
}

// The accounting store is separate from the disposable trial stores.
// The caller must supply the entire precommitted ordered roster to finish.
export function ledger(plan, registeredDigest, materialDigest) {
  const { design, environmentDigest, retrievalDigest } = plan
  const { scopeDigest, receiverDigest } = design
  const store = new LocalEvidenceStore(':memory:')
  const access = {
    scopeDigest, receiverDigest, readable: new Set(), environmentDigest, retrievalDigest,
    safety: 'unknown', // no independent live host safety clearance
  }
  const windows = [], heads = [], roster = plan.pools.flatMap(p => p.tasks)
  const asOf = clock
  function keep(objects) {
    store.putBatch({ objects: objects.map(object => ({ object })) })
    for (const item of objects) access.readable.add(item.digest)
  }
  keep(material().objects)
  return {
    close: () => store.close(),
    async seal(task, capsule, pull, push) {
      assert.deepEqual(task, roster[windows.length])
      assert.equal(capsule.digest, task.capsuleDigest)
      const assignments = [pull.assignment, push.assignment]
      const window = { windowId: task.windowId, assignments }
      const append = [], objects = [capsule]
      for (const trial of [pull, push]) {
        const { assignment, decisionDigest, packet, grade, cost, search } = trial
        const primary = trial === push
        assert.equal(assignment.arm, primary ? 'push' : 'pull')
        assert.equal(assignment.opportunityId, primary ? task.pushId : task.pullId)
        assert.equal(assignment.capsuleDigest, task.capsuleDigest)
        assert.equal(assignment.subscription.status, !primary ? 'control' : search.risk ? 'recommended' : 'local_sufficient')
        const offered = primary && search.risk
        assert.equal(!!assignment.selected, offered)
        assert.equal(packet !== null, search.readAt !== null)
        assert.equal(packet?.request === null, offered)
        const base = { decisionDigest, receivedAt: clock }
        if (packet) {
          assert.equal(packet.content.provenance.contentDigest, materialDigest)
          const observation = await receipt(packet)
          objects.push(packet.plan, observation)
          if (offered) {
            assert.equal(search.readAt, 0)
            append.push({ ...base, kind: 'delivered', objectDigest: packet.plan.digest },
              { ...base, kind: 'opened' }, { ...base, kind: 'injection', objectDigest: observation.digest })
          } else {
            const { request } = packet
            assert.equal(request.trigger, 'agent')
            append.push(request, { ...base, kind: 'lookup_read', requestId: request.requestId,
              planDigest: packet.plan.digest, observationDigest: observation.digest, cost: 1536 / denominator })
          }
        }
        assert.ok(cost <= denominator * plan.armCostCap)
        append.push({ ...base, kind: 'lookup_close', requests: Number(!!packet?.request) },
          { ...base, kind: 'grade', passed: grade.passed, cost: cost / denominator })
      }
      keep(objects)
      const { head, result } = auditStoredRecommendation(store, { design, ...window, asOf, append }, access)
      const deliveries = Number(push.search.risk)
      assert.equal(result.counts.delivered, deliveries)
      assert.equal(result.counts.opened, deliveries)
      assert.equal(result.counts.injected + result.counts.adopted, 0)
      for (const trial of [pull, push]) {
        const arm = result.lookups.arms[trial.assignment.arm]
        assert.equal(arm.read, Number(!!trial.packet?.request))
        assert.equal(arm.injected + arm.pending, 0)
        assert.equal(arm.explicitZero, 1 - arm.read)
      }
      windows.push(window)
      heads.push(head)
      return head
    },
    finish() {
      assert.equal(windows.length, roster.length)
      const report = assessPairedRoute(store, { plan, registeredDigest, asOf, windows }, access)
      assert.equal(report.evidenceDigest, hash([registeredDigest, asOf, heads]))
      assert.ok(report.complete && !report.stale)
      return report
    },
  }
}
