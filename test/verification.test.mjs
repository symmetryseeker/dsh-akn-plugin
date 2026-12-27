import assert from 'node:assert/strict'
import test from 'node:test'
import { createContextPlan, createTaskCapsule, formatVerificationContext, injectContextPlan } from '../dist/client.js'

function sections() {
  const title = 'Review the agenda'
  const summary = 'Check slot availability first.'
  const warning = 'Stop if the room is booked.'
  return {
    card: {
      title, summary, intendedUses: [title], taskFamilies: ['tool-operation'],
      knownFailureModes: [warning], outOfScopeUses: [warning],
      safetyLabels: ['unverified', 'no-automatic-execution', 'declared-risk:read_only',
        'capabilities-declared', 'one-hop-peer', 'verify-before-use'],
    },
    recipe: {
      preconditions: ['Read the current schedule'], checkpoints: ['Confirm the date'], fallbacks: [],
      strategy: summary, stopConditions: [warning],
      steps: [{ stepId: 'review', riskClass: 'read_only', requiredCapabilities: ['calendar'], instruction: summary }],
    },
  }
}

test('verification rendering collapses exact copies and retains scope, risk and constraints', () => {
  const source = sections()
  const before = structuredClone(source)
  const text = formatVerificationContext(source)
  const view = JSON.parse(text)
  assert.deepEqual(source, before)
  assert.ok(Buffer.byteLength(text) < Buffer.byteLength(JSON.stringify(source)))
  for (const value of [source.card.title, source.card.summary, source.recipe.stopConditions[0]]) {
    assert.equal(text.split(value).length, 2)
  }
  assert.deepEqual(view.safetyLabels, source.card.safetyLabels)
  assert.deepEqual(view.taskFamilies, source.card.taskFamilies)
  assert.deepEqual(view.requiredCapabilities, ['calendar'])
  assert.equal(view.stepId, 'review')
  assert.equal(view.riskClass, 'read_only')
  assert.deepEqual(view.preconditions, source.recipe.preconditions)
  assert.deepEqual(view.checkpoints, source.recipe.checkpoints)
  assert.deepEqual(view['stopConditions / knownFailureModes / outOfScopeUses'], source.recipe.stopConditions)
})

test('verification renderer leaves other shapes, extra sections and differing constraints intact', () => {
  for (const change of [
    s => { delete s.recipe },
    s => { s.cases = [{negative: {outcomeSummary:'wrong date'}}] },
    s => { s.evidence = [] },
    s => { s.card.source = 'publisher' },
    s => { s.card.intendedUses.push('other use') },
    s => { s.card.knownFailureModes.push('other risk') },
    s => { s.card.outOfScopeUses[0] = 'other scope' },
    s => { s.card.safetyLabels.shift() },
    s => { s.card.safetyLabels.splice(1, 1) },
    s => { s.recipe.stopConditions = [] },
    s => { s.recipe.strategy += ' Confirm timezone.' },
    s => { s.recipe.fallbacks.push('Ask the owner') },
    s => { s.recipe.steps.push(s.recipe.steps[0]) },
    s => { s.recipe.steps[0].instruction = 'another instruction' },
    s => { s.recipe.steps[0].riskClass = 'write' },
    s => { s.recipe.steps[0].approval = 'required' },
  ]) {
    const input = sections()
    change(input)
    assert.equal(formatVerificationContext(input), JSON.stringify(input), change.toString())
  }
})

test('changing the rendered prompt preserves the original verification budget and receipts', async () => {
  const source = sections()
  const capsule = createTaskCapsule({ taxonomy: ['tool-operation'], abstractIntent: 'Review schedule',
    constraints: [], acceptanceTraits: [], riskClass: 'read_only', omittedSensitiveFields: ['rawPrompt'] })
  const plan = createContextPlan(capsule, [{
    title: source.card.title, summary: source.card.summary, intendedUseSummary: source.card.intendedUses,
    outOfScopeSummary: source.card.outOfScopeUses, knownFailureSummary: source.card.knownFailureModes,
    safetyLabels: source.card.safetyLabels, taskFamilies: source.card.taskFamilies, sourceSummary: 'fixture',
    experienceId: 'urn:example:calendar', revision: 1, digest: 'sha256:' + 'a'.repeat(64),
    compatibility: 'compatible', maxEvidenceLevel: 'H0', scoreExplanation: ['Matched'],
    availableSections: ['card', 'recipe'], estimatedSectionTokens: { card: 256, recipe: 256 },
  }], { purpose: 'verify', estimatedMaxTokens: 512 })
  const surfaces = []
  const deliver = render => injectContextPlan({
    plan, now: '2026-01-01T00:00:00.000Z',
    source: { async read(experienceRef) { return { experienceRef, sections: source } } },
    async inject([{sections}]) {
      surfaces.push(render(sections))
      return { injectedSections: Object.keys(sections) }
    },
    record() {},
  })
  const original = await deliver(JSON.stringify)
  const compact = await deliver(formatVerificationContext)
  assert.equal(compact.length, 1)
  assert.deepEqual(compact, original)
  assert.ok(Buffer.byteLength(surfaces[1]) < Buffer.byteLength(surfaces[0]))
  source.card.safetyLabels.push('local-rollback-or-harm')
  await assert.rejects(deliver(formatVerificationContext), /requires review/)
  assert.equal(surfaces.length, 2)
})
