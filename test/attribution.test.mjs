import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import canonicalize from 'canonicalize'
import {
  auditRecommendationWindow, boundMarginalTransfer, projectKnowledgeClaim, recommendationDecisionDigest,
} from '../dist/client.js'

const hash = value => 'sha256:' + createHash('sha256').update(value).digest('hex')
const fixture = JSON.parse(readFileSync('test/fixtures/aexp-20260820/experience_revision.json', 'utf8'))
function revision(change) {
  const { digest, ...body } = structuredClone(fixture)
  change(body, body.claims[0])
  return { ...body, digest: hash(canonicalize(body)) }
}
const authorized = r => new Set([r.digest, r.evidenceRefs[0].digest])
const now = new Date('2026-08-20T00:00:00Z')

test('the local claim index keeps the original evidence level and exact revision, without the text', () => {
  for (const [category, type, mode, kind] of [
    ['knowledge', 'compatibility', 'observational', 'compatibility'],
    ['experience', 'strategy_works', 'observational', 'execution_strategy'],
    ['judgment', 'failure_cause', 'causal', 'execution_strategy'],
    ['counterexample', 'strategy_works', 'observational', 'negative_result'],
    ['constraint', 'safety_constraint', 'constraint', 'safety_constraint'],
  ]) {
    const r = revision((body, c) => { body.kind = kind; c.type = type; c.mode = mode })
    const entry = projectKnowledgeClaim(r, 'x', authorized(r), now)
    assert.equal(entry.category, category)
    assert.equal(entry.declaredLevel, 'H0')
    assert.deepEqual(entry.ref, { revisionDigest: r.digest, claimId: 'x' })
    assert.deepEqual(entry.supporting, [r.evidenceRefs[0].digest])
    assert.equal('statement' in entry, false)
    assert.equal('publisher' in entry, false)
  }
})

test('unreadable counterevidence, withdrawal, ambiguous claim, mutation and expired scope suppress the index', () => {
  const conflict = hash('counterexample')
  const r = revision((body, c) => {
    c.contradictingEvidenceRefs.push({ ...body.evidenceRefs[0], refId: 'conflict', digest: conflict })
  })
  const allow = authorized(r)
  assert.equal(projectKnowledgeClaim(r, 'x', allow, now), null)
  allow.add(conflict)
  assert.deepEqual(projectKnowledgeClaim(r, 'x', allow, now).contradicting, [conflict])
  allow.delete(r.digest)
  assert.equal(projectKnowledgeClaim(r, 'x', allow, now), null)
  for (const row of [
    { ...fixture, title: 'modified' },
    revision((body, c) => body.claims.push(c)),
    revision((body, c) => { c.scope.expiresAt = now.toISOString() }),
    revision(body => { body.governance.retention = { maxDays: 1 } }),
    revision(body => { body.createdAt = '2026-08-21T00:00:00Z' }),
  ]) assert.equal(projectKnowledgeClaim(row, 'x', authorized(row), now), null)
})

const values = { correction: 1, regression: 1.5 }
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, a + ' != ' + b)
const comparison = {
  pull: { passed: 15, total: 20, missing: 0 }, push: { passed: 16, total: 20, missing: 0 },
  values, incrementalCost: 0,
}
test('the same five point lift permits both positive and negative utility', () => {
  const { net, corrected, regressed } = boundMarginalTransfer(comparison)
  near(net.lower, -0.05)
  near(net.upper, 0.05)
  near(corrected.lower, 1 / 20)
  near(corrected.upper, 5 / 20)
  near(regressed.lower, 0)
  near(regressed.upper, 4 / 20)
  for (const bad of [
    { pull: { ...comparison.pull, missing: 6 } }, { push: { ...comparison.push, total: 0 } },
    { incrementalCost: Infinity }, { values: { ...values, regression: -1 } },
  ]) assert.throws(() => boundMarginalTransfer({ ...comparison, ...bad }))
})

test('all small margins, missing-label completions and attainable joint tables agree with the bounds', () => {
  const margins = []
  for (let total = 1; total <= 5; total++)
    for (let passed = 0; passed <= total; passed++)
      for (let missing = 0; missing <= total - passed; missing++) margins.push({ total, passed, missing })
  let checked = 0
  for (const pull of margins) for (const push of margins) for (const h of [0.5, 1, 1.5]) {
    const result = boundMarginalTransfer({
      pull, push, values: { correction: 1, regression: h }, incrementalCost: 0.125,
    })
    // Scale both margins to an integer grid. Enumerate cells, not the closed-form endpoints.
    const n = pull.total * push.total
    const possible = { corrected: [], regressed: [], net: [] }
    for (let x = pull.passed; x <= pull.passed + pull.missing; x++)
      for (let y = push.passed; y <= push.passed + push.missing; y++)
        for (let both = 0; both <= n; both++) {
          const lost = x * push.total - both
          const gained = y * pull.total - both
          const neither = n - both - lost - gained
          if (Math.min(lost, gained, neither) < 0) continue
          possible.corrected.push(gained / n)
          possible.regressed.push(lost / n)
          possible.net.push((gained - h * lost) / n - 0.125)
        }
    for (const [k, outcomes] of Object.entries(possible)) {
      near(result[k].lower, Math.min(...outcomes))
      near(result[k].upper, Math.max(...outcomes))
    }
    checked++
  }
  assert.equal(checked, 9075)
})

const design = {
  scopeDigest: hash('local'), receiverDigest: hash('receiver'), stratumDigest: hash('stratum'),
  policyDigest: hash('policy'), evaluatorDigest: hash('evaluator'), values, pushProbability: 0.5,
}
const ref = projectKnowledgeClaim(fixture, 'x', authorized(fixture), now).ref
const assignments = ['control', 'recommended', 'withheld', 'no_match'].map(reason => ({
  opportunityId: reason, capsuleDigest: hash(reason), assignedAt: now.toISOString(),
  arm: reason === 'control' ? 'pull' : 'push', reason, candidates: reason === 'no_match' ? [] : [ref],
  selected: reason === 'recommended' ? ref : null,
}))
const asOf = '2026-08-21T00:00:00Z'
const receipts = assignments.map((row, i) => ({
  decisionDigest: recommendationDecisionDigest(design, row),
  passed: i !== 2, cost: i === 0 ? 0.1 : 0.2, receivedAt: i === 3 ? '2026-08-22T00:00:00Z' : asOf,
}))
const audit = changes => auditRecommendationWindow({ design, asOf, assignments, receipts, ...changes })

test('the full roster includes abstentions, late outcomes and unpriced tasks without imputing zero', () => {
  const early = audit()
  assert.deepEqual(early.decisions, { control: 1, no_match: 1, withheld: 1, recommended: 1 })
  assert.deepEqual(early.arms.push, { total: 3, passed: 1, missing: 1, knownCost: 0.4, missingCost: 1 })
  assert.equal(early.bounds.net, null)
  assert.deepEqual(early.bounds.treatment, { lower: 1 / 3, upper: 2 / 3 })
  const final = audit({ asOf: receipts[3].receivedAt })
  assert.equal(final.arms.push.missing, 0)
  near(final.incrementalCost, 0.1)
  near(final.bounds.net.lower, -0.6)
  const partial = audit({ receipts: [{ ...receipts[0], cost: null }, { ...receipts[1], passed: null }] })
  assert.equal(partial.arms.pull.missingCost, 1)
  assert.equal(partial.arms.push.missing, 3)
  assert.equal(partial.bounds.net, null)
  assert.equal(audit({ assignments: [assignments[0]], receipts: [] }).bounds, null)
})

test('wrong policy, wrong revision, invalid support, replay and impossible decisions fail closed', () => {
  for (const change of [
    { design: { ...design, policyDigest: hash('new') } },
    { design: { ...design, pushProbability: 0 } },
    { design: { ...design, pushProbability: 1 } },
    { assignments: [...assignments, assignments[0]] },
    { assignments: [{ ...assignments[0], selected: ref }], receipts: [] },
    { assignments: [{ ...assignments[1], candidates: [ref, ref] }], receipts: [] },
    { assignments: [{ ...assignments[1], selected: { ...ref, revisionDigest: hash('new') } }], receipts: [] },
    { receipts: [receipts[0], receipts[0]] },
    { receipts: [{ ...receipts[0], receivedAt: '2026-08-19T00:00:00Z' }] },
    { asOf: '2026-08-19T00:00:00Z' },
  ]) assert.throws(() => audit(change))
})
