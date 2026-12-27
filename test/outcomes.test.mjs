import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { build } from 'esbuild'

const dir = mkdtempSync(join(tmpdir(), 'aen-outcomes-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const bundle = join(dir, 'fixture.cjs')
await build({
  define: { 'import.meta.url': JSON.stringify(import.meta.url) },
  stdin: { contents: `
    export { LocalEvidenceStore } from '@aen/local-store'
    export { createFeedbackEvent } from '@aen/client'
    export { finalizeProtocolObject, validateProtocolObject, sha256 } from '@aen/protocol'
    export * from './apps/aen/src/outcomes.ts'
  `, resolveDir: process.cwd() },
  tsconfig: 'tsconfig.json', platform: 'node', target: 'node22', format: 'cjs', bundle: true, outfile: bundle,
})
const { LocalEvidenceStore, createFeedbackEvent, finalizeProtocolObject: finalize, validateProtocolObject,
  sha256, withMeasurement, saveFeedback, reuseReport, hasPriorInjection } = createRequire(import.meta.url)(bundle)

const now = '2026-08-20T00:00:00Z'
const experienceRef = { experienceId: 'urn:example:note', revision: 1, digest: sha256('note') }
const secondRef = { ...experienceRef, revision: 2, digest: sha256('revision') }
const runId = 'abc01234-0000-4000-8000-000000000001'
function database(t) {
  const store = new LocalEvidenceStore(join(dir, t.name + '.sqlite'))
  t.after(() => store.close())
  return store
}
function event(options = {}) {
  return createFeedbackEvent({ experienceRef, decision: 'viewed', now, ...options })
}
function observation(options = {}) {
  return finalize({
    protocolVersion: '0.1', objectType: 'context_injection_observation', createdAt: now,
    injectionId: 'urn:observation:1', planId: 'urn:plan:1', experienceRef, estimatedTokens: 20,
    fetchedSections: ['card'], injectedSections: ['card'], contentDigests: [sha256('card')], ...options,
  })
}
function put(store, ...events) {
  store.putBatch({ objects: events.map(object => ({ object, role: 'fixture' })) })
}

test('private measurement changes identity and digest, enforces rollback decision and strict fields', () => {
  const source = event()
  assert.strictEqual(withMeasurement(source), source)
  const measured = withMeasurement(source, { runId, before: false, after: true, extraCost: 0 })
  assert.notEqual(measured.digest, source.digest)
  assert.notEqual(measured.feedbackId, source.feedbackId)
  assert.equal(validateProtocolObject(measured).ok, true)
  assert.equal(source.extensions, undefined)
  for (const row of [{ runId: 'task text' }, { runId, task: 'task text' }, { runId, before: 1 },
    { runId, extraCost: -1 }, { runId, extraCost: Infinity }, { runId, rolledBack: true }]) {
    assert.throws(() => withMeasurement(source, row))
  }
  assert.throws(() => withMeasurement(event({ decision: 'rolled_back' }), { runId, rolledBack: false }), /rolled_back/)
  assert.throws(() => withMeasurement(event({ sharingScope: 'team' }), { runId }), /private/)
  assert.throws(() => withMeasurement({ ...source, outcome: 'helpful' }, { runId }), /private/)
})

test('local feedback separates adoption, unique injected receipts, paired results and rollbacks', t => {
  const store = database(t)
  const injectionObservation = observation()
  saveFeedback(store, event({ injectionObservation }), injectionObservation)
  const adopted = withMeasurement(event({ injectionObservation, decision: 'adopted', reasonCodes: ['private-code'] }),
    { runId, before: false, after: true, extraCost: 0.5 })
  saveFeedback(store, adopted, injectionObservation)
  saveFeedback(store, adopted, injectionObservation)
  const skipped = observation({ injectedSections: [], estimatedTokens: 0 })
  saveFeedback(store, event({ injectionObservation: skipped }), skipped)
  saveFeedback(store, withMeasurement(event({ decision: 'rolled_back', outcome: 'harmful' }),
    { runId: runId.replace(/1$/, '2'), after: false }))
  saveFeedback(store, event({ decision: 'rolled_back' }))
  saveFeedback(store, event({ experienceRef: secondRef }))
  const report = reuseReport(store, experienceRef.digest)
  const summary = { total: 2, paired: 1, unobserved: 1, corrected: 1, regressed: 0, unchangedPass: 0,
    unchangedFail: 0, rollbacks: 1, missingRollback: 1, observedCost: 0.5, missingCost: 1 }
  assert.deepEqual(report, {
    feedback: 5, adopted: 1, injected: 1, adoptedWithInjection: 1, harmful: 1, rolledBack: 2,
    peerFeedback: 0, peerHelpful: 0, peerHarmful: 0, peerRolledBack: 0, measuredRuns: 2, duplicateRuns: 0,
    stages: { measured: 2, fetched: 1, injected: 1, adopted: 1, retained: 1, rolledBack: 1 },
    summary, taskSummary: summary,
    withoutAdoptionSummary: { ...summary, total: 1, paired: 0, corrected: 0, missingRollback: 0, observedCost: 0 },
  })
  assert.equal(reuseReport(store).feedback, 6)
  assert.equal(reuseReport(store, secondRef.digest).measuredRuns, 0)
  assert.throws(() => reuseReport(store, 'short-id'), /digest/)
})

test('no orphan observations, marker spoofing, or unverified injection credit', t => {
  const store = database(t)
  const receipt = observation()
  const adoption = event({ decision: 'adopted', injectionObservation: receipt })
  const spoof = event({ reasonCodes: ['context_injection:' + receipt.digest] })
  assert.throws(() => saveFeedback(store, spoof), /observation/)
  assert.throws(() => saveFeedback(store, adoption), /observation/)
  assert.throws(() => saveFeedback(store, adoption, { ...receipt, estimatedTokens: 200 }), /observation/)
  assert.throws(() => saveFeedback(store, event({ injectionObservation: receipt, reasonCodes: spoof.reasonCodes }),
    receipt), /observation/)
  for (const injectionObservation of [observation({ experienceRef: secondRef }), observation({ contentDigests: [] }),
    observation({ injectedSections: ['recipe'] }), observation({ injectedSections: ['card', 'card'] })]) {
    assert.throws(() => saveFeedback(store, event({ injectionObservation }), injectionObservation), /observation/)
  }
  assert.equal(store.listObjects().length, 0)
  // Legacy data can contain an unbound marker or a receipt from another revision.
  put(store, adoption, observation({ experienceRef: secondRef }))
  const report = reuseReport(store)
  assert.equal(report.adopted, 1)
  assert.equal(report.injected, 0)
  assert.equal(report.adoptedWithInjection, 0)
})

test('conflicting runs cannot double count even with a direct import', t => {
  const store = database(t)
  const source = withMeasurement(event(), { runId, before: false, after: true, extraCost: 1 })
  saveFeedback(store, source)
  const receipt = observation({ experienceRef: secondRef })
  const conflict = withMeasurement(event({ experienceRef: secondRef, injectionObservation: receipt }),
    { runId: runId.toUpperCase(), before: true, after: false, extraCost: 2 })
  assert.throws(() => saveFeedback(store, conflict, receipt), /Duplicate/)
  assert.equal(store.getByDigest(receipt.digest), undefined)
  assert.equal(reuseReport(store).taskSummary.corrected, 1)
  assert.equal(reuseReport(store).summary.corrected, 0)
  put(store, conflict)
  const report = reuseReport(store)
  assert.equal(report.duplicateRuns, 1)
  assert.equal(report.summary.total, 0)
  assert.equal(report.summary.observedCost, 0)
  assert.equal(report.taskSummary.total, 0)
  assert.equal(report.withoutAdoptionSummary.total, 0)
  assert.equal(report.stages.measured, 0)
  assert.equal(reuseReport(store, experienceRef.digest).duplicateRuns, 1)
  assert.equal(reuseReport(store, secondRef.digest).measuredRuns, 0)
})

test('peer and aggregate feedback never contribute local observations or outcomes', t => {
  const store = database(t)
  const receipt = observation()
  const team = event({ sharingScope: 'team', injectionObservation: receipt, decision: 'adopted', outcome: 'helpful' })
  assert.throws(() => saveFeedback(store, team, receipt), /private/)
  put(store, receipt, team, event({ sharingScope: 'team', decision: 'rolled_back', outcome: 'harmful' }),
    event({ sharingScope: 'public_aggregate', decision: 'rolled_back', outcome: 'harmful' }))
  const report = reuseReport(store)
  assert.equal(report.peerFeedback, 2)
  assert.equal(report.peerHelpful, 1)
  assert.equal(report.peerHarmful, 1)
  assert.equal(report.peerRolledBack, 1)
  for (const field of ['feedback', 'adopted', 'injected', 'adoptedWithInjection', 'harmful', 'rolledBack', 'measuredRuns']) {
    assert.equal(report[field], 0)
  }
  assert.equal(report.summary.total, 0)
})

test('only verified retained adoption contributes acceptance pairs, including regressions', t => {
  const store = database(t)
  let sequence = 0
  function measure(decision, injectedSections, checks = { before:false, after:true }) {
    const id = runId.replace(/1$/, String(++sequence))
    const injectionObservation = injectedSections && observation({
      injectedSections, injectionId: 'urn:read:' + sequence,
    })
    const source = event({ decision, injectionObservation })
    saveFeedback(store, withMeasurement(source, { runId:id, ...checks, extraCost:1 }), injectionObservation)
  }
  measure('rejected')
  measure('viewed')
  measure('viewed', [])
  assert.equal(hasPriorInjection(store, event()), false)
  measure('viewed', ['card'])
  measure('rejected', ['card'])
  assert.equal(hasPriorInjection(store, event()), true)
  const unused = reuseReport(store)
  assert.deepEqual(unused.stages, { measured:5, fetched:3, injected:2, adopted:0, retained:0, rolledBack:0 })
  assert.equal(unused.summary.corrected, 0)
  assert.equal(unused.summary.unobserved, 5)
  assert.equal(unused.taskSummary.corrected, 5)
  assert.deepEqual(unused.withoutAdoptionSummary, unused.taskSummary)

  measure('adopted', ['card'])
  measure('adopted', ['card'], { before:true, after:false })
  measure('adopted', ['card'], { before:false })
  const report = reuseReport(store)
  assert.deepEqual(report.stages, { measured:8, fetched:6, injected:5, adopted:3, retained:3, rolledBack:0 })
  assert.equal(report.summary.total, 8)
  assert.equal(report.summary.paired, 2)
  assert.equal(report.summary.corrected, 1)
  assert.equal(report.summary.regressed, 1)
  assert.equal(report.summary.unobserved, 6)
  assert.equal(report.summary.observedCost, 8)
  assert.equal(report.taskSummary.corrected, 6)
  assert.equal(report.taskSummary.regressed, 1)
  assert.equal(report.taskSummary.unobserved, 1)
  assert.deepEqual(report.withoutAdoptionSummary, unused.taskSummary)
})

test('a task that still succeeds after a rollback is no longer a retained adoption', t => {
  const store = database(t)
  const receipt = observation()
  const adopted = event({ decision:'adopted', injectionObservation:receipt })
  saveFeedback(store, withMeasurement(adopted, { runId, before:false, after:true, extraCost:1 }), receipt)
  const rollback = withMeasurement(event({ decision:'rolled_back' }), { runId, after:true, extraCost:3 })
  saveFeedback(store, rollback)
  saveFeedback(store, rollback)
  saveFeedback(store, withMeasurement(event({experienceRef:secondRef}), {
    runId:runId.replace(/1$/, '2'), before:false, after:true, extraCost:5,
  }))
  const report = reuseReport(store, experienceRef.digest)
  assert.deepEqual(report.stages, { measured:1, fetched:1, injected:1, adopted:1, retained:0, rolledBack:1 })
  assert.equal(report.summary.corrected, 0)
  assert.equal(report.summary.rollbacks, 1)
  assert.equal(report.summary.observedCost, 3)
  assert.equal(report.taskSummary.corrected, 1)
  assert.equal(report.initialSummary.corrected, 1)
  assert.equal(report.initialSummary.observedCost, 1)
  assert.equal(report.withoutAdoptionSummary.total, 0)
  const other = reuseReport(store, secondRef.digest)
  assert.deepEqual(other.stages, { measured:1, fetched:0, injected:0, adopted:0, retained:0, rolledBack:0 })
  assert.equal(other.withoutAdoptionSummary.corrected, 1)
  assert.equal(other.initialSummary, undefined)
})

test('an imported adoption with an orphan marker gets no credit from a separate receipt', t => {
  const store = database(t)
  const adoption = event({ decision:'adopted', injectionObservation:observation() })
  const unrelated = observation({ injectionId:'urn:other' })
  put(store, withMeasurement(adoption, { runId, before:false, after:true }))
  saveFeedback(store, event({ injectionObservation:unrelated }), unrelated)
  const report = reuseReport(store)
  assert.equal(report.injected, 1)
  assert.equal(report.adopted, 1)
  assert.equal(report.adoptedWithInjection, 0)
  assert.deepEqual(report.stages, { measured:1, fetched:0, injected:0, adopted:0, retained:0, rolledBack:0 })
  assert.equal(report.summary.corrected, 0)
  assert.equal(report.withoutAdoptionSummary.corrected, 1)
  const rollback = event({ decision:'rolled_back', injectionObservation:unrelated })
  saveFeedback(store, withMeasurement(rollback, {runId, after:false}), unrelated)
  assert.deepEqual(reuseReport(store).stages, {
    measured:1, fetched:1, injected:1, adopted:0, retained:0, rolledBack:1,
  })
})

test('one terminal rollback replaces only the final result, even with a missing follow-up check', t => {
  const store = database(t)
  const initial = withMeasurement(event(), { runId, before:false, after:true, extraCost:3 })
  const rollback = withMeasurement(event({ decision:'rolled_back' }), { runId, extraCost:4 })
  saveFeedback(store, initial)
  for (const conflict of [
    withMeasurement(event({ decision:'rolled_back',experienceRef:secondRef }), { runId }),
    withMeasurement(event({ decision:'rolled_back' }), { runId, before:true }),
    withMeasurement(event(), { runId, after:false }),
  ]) assert.throws(() => saveFeedback(store, conflict), /Duplicate/)
  saveFeedback(store, rollback)
  const retry = withMeasurement(event({ decision:'rolled_back', now:'2026-08-21T00:00:00Z' }),
    { runId: runId.toUpperCase(), rolledBack:true, extraCost:4 })
  assert.deepEqual(saveFeedback(store, retry), { feedbackDigest:rollback.digest, duplicate:true })
  assert.throws(() => saveFeedback(store, withMeasurement(event({decision:'rolled_back'}), {runId, after:true})), /Duplicate/)
  assert.equal(saveFeedback(store, initial).duplicate,true)
  const report = reuseReport(store)
  assert.equal(report.feedback,2)
  assert.equal(report.rolledBack,1)
  assert.equal(report.initialSummary.corrected,1)
  assert.equal(report.summary.total,1)
  assert.equal(report.summary.paired,0)
  assert.equal(report.summary.unobserved,1)
  assert.equal(report.summary.corrected,0)
  assert.equal(report.summary.rollbacks,1)
  assert.equal(report.summary.observedCost,4)
  assert.equal(store.getByDigest(initial.digest).digest,initial.digest)
})

test('legacy standalone rollback remains terminal and conflicting imports stay out of scoped reports', t => {
  const store = database(t)
  const initial = withMeasurement(event(), { runId, before:false, after:true })
  const rollback = withMeasurement(event({decision:'rolled_back'}), { runId })
  const { digest, ...draft } = rollback
  const legacy = finalize({ ...draft, feedbackId:initial.feedbackId })
  put(store,legacy)
  assert.equal(saveFeedback(store,rollback).feedbackDigest,legacy.digest)
  assert.equal(reuseReport(store).summary.rollbacks,1)
  assert.throws(() => saveFeedback(store,initial))
  const otherId = runId.replace(/1$/,'2')
  const conflict = withMeasurement(event({decision:'rolled_back',experienceRef:secondRef}),{runId:otherId})
  put(store, conflict, withMeasurement(event(), {runId:otherId,before:false,after:true}))
  for (const filter of [undefined,experienceRef.digest,secondRef.digest]) {
    const report = reuseReport(store,filter)
    assert.equal(report.duplicateRuns,1)
    assert.equal(report.summary.corrected,0)
    assert.equal(report.measuredRuns,filter === secondRef.digest ? 0 : 1)
  }
})
