import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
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

test('one receipt cannot support multiple measured runs, even after reopening the store', t => {
  const path = join(dir, 'ownership.sqlite')
  const receipt = observation()
  const adopted = event({ decision: 'adopted', injectionObservation: receipt })
  const row = { runId, before: false, after: true }
  const initial = withMeasurement(adopted, row)
  const original = new LocalEvidenceStore(path)
  try { saveFeedback(original, initial, receipt) } finally { original.close() }
  const store = new LocalEvidenceStore(path)
  t.after(() => store.close())
  const other = withMeasurement(adopted, { ...row, runId: runId.replace(/1$/, '2') })
  assert.throws(() => saveFeedback(store, other, receipt), /another measured run/)
  assert.equal(store.getByDigest(other.digest), undefined)
  assert.equal(saveFeedback(store, initial, receipt).duplicate, true)
  assert.equal(reuseReport(store).summary.corrected, 1)
  // A historical import is still observable, but neither run can claim the same receipt.
  put(store, other)
  for (const report of [reuseReport(store), reuseReport(store, experienceRef.digest),
    reuseReport(store, undefined, { runIds: [runId] })]) {
    assert.equal(report.stages.adopted, 0)
    assert.equal(report.stages.injected, 0)
    assert.equal(report.stages.fetched, 0)
    assert.equal(report.summary.corrected, 0)
    assert.equal(report.ambiguousReceiptRuns, report.measuredRuns)
    assert.equal(report.taskSummary.corrected, report.measuredRuns)
  }
})

test('a cohort retains misses, independent successes and missing reports, excludes unrelated feedback', t => {
  const store = database(t)
  const ids = Array.from({length: 6}, (_, i) => runId.replace(/1$/, String(i + 1)))
  const receipt = observation()
  const adoption = event({ decision: 'adopted', injectionObservation: receipt })
  saveFeedback(store, withMeasurement(adoption, { runId, before: false, after: true, extraCost: 3 }), receipt)
  saveFeedback(store, withMeasurement(event({ decision: 'rejected' }),
    { runId: ids[1], before: true, after: true, extraCost: 0 }))
  saveFeedback(store, withMeasurement(event(), { runId: ids[5], before: true, after: false, extraCost: 50 }))
  const roster = { runIds: ids.slice(0, 5), withoutCard: [
    { runId: ids[2], reason: 'no_match', before: true, after: false, extraCost: 1 },
    { runId: ids[3], reason: 'not_searched', before: false, after: true, extraCost: 0 },
  ] }
  const report = reuseReport(store, undefined, roster)
  assert.equal(report.feedback, 2)
  assert.equal(report.measuredRuns, 4)
  assert.equal(report.taskSummary.corrected, 2)
  assert.equal(report.taskSummary.regressed, 1)
  assert.equal(report.summary.corrected, 1)
  assert.equal(report.summary.regressed, 0)
  assert.equal(report.summary.observedCost, 4)
  assert.equal(report.withoutAdoptionSummary.total, 3)
  assert.equal(report.cohort.planned, 5)
  assert.equal(report.cohort.withFeedback, 2)
  assert.equal(report.cohort.withoutCard, 2)
  assert.equal(report.cohort.missingReports, 1)
  assert.equal(report.cohort.unpaired, 1)
  assert.deepEqual(report.cohort.byReason, { not_searched: 1, no_match: 1, blocked: 0, unavailable: 0, withdrawn: 0 })
  assert.deepEqual(report.cohort.netChangeBounds, [0, 0.4])
  assert.equal(reuseReport(store, undefined, { runIds: [...roster.runIds].reverse() }).cohort.rosterDigest,
    report.cohort.rosterDigest)
  saveFeedback(store, withMeasurement(event({ decision:'rolled_back' }), { runId, after: false, extraCost: 4 }))
  const final = reuseReport(store, undefined, roster)
  assert.equal(final.cohort.withFeedback, 2)
  assert.equal(final.taskSummary.corrected, 1)
  assert.equal(final.initialSummary.corrected, 2)
  assert.equal(final.summary.rollbacks, 1)
  assert.equal(final.summary.observedCost, 5)
  assert.equal(final.summary.corrected, 0)
  assert.deepEqual(final.cohort.netChangeBounds, [-0.2, 0.2])
  assert.equal(reuseReport(store).measuredRuns, 3)
})

test('cohort results fail on contradictory or extra rows and distinguish incomplete from missing', t => {
  const store = database(t)
  const noCard = { runId, reason: 'no_match', before: false }
  const runIds = [runId.toUpperCase()]
  const summarize = input => reuseReport(store, undefined, input)
  const report = summarize({ runIds, withoutCard: [noCard] })
  assert.equal(report.cohort.unpaired, 1)
  assert.equal(report.cohort.missingReports, 0)
  assert.deepEqual(report.cohort.netChangeBounds, [0, 1])
  assert.deepEqual(summarize({ runIds }).cohort.netChangeBounds, [-1, 1])
  assert.throws(() => reuseReport(store, experienceRef.digest, { runIds }), /filtered/)
  for (const input of [{runIds: []}, {runIds: [runId, ...runIds]}, {runIds, withoutCard: [noCard, noCard]},
    {runIds, withoutCard: [{ ...noCard, runId: runId.replace(/1$/, '9') }]},
    ...[{text:'raw prompt'}, {extraCost:-1}, {reason:'adopted'}, {rolledBack:true}].map(change =>
      ({runIds, withoutCard: [{...noCard, ...change}]}))]) assert.throws(() => summarize(input))
  saveFeedback(store, withMeasurement(event(), {runId}))
  assert.throws(() => summarize({runIds, withoutCard: [noCard]}), /both feedback/)
  put(store, withMeasurement(event({experienceRef:secondRef}), {runId}))
  assert.throws(() => summarize({runIds}), /Conflicting feedback/)
})

test('CLI cohort example reports unobserved outcomes without creating feedback', () => {
  const args = ['dist/aen.js', '--store', ':memory:', 'outcomes', '--cohort', 'examples/cohort.json']
  const report = JSON.parse(execFileSync(process.execPath, args, {encoding: 'utf8'}))
  assert.equal(report.cohort.planned, 4)
  assert.equal(report.cohort.missingReports, 1)
  assert.equal(report.cohort.unpaired, 2)
  assert.equal(report.taskSummary.corrected, 1)
  assert.equal(report.taskSummary.regressed, 1)
  assert.equal(report.summary.corrected, 0)
  assert.equal(report.feedback, 0)
  assert.deepEqual(report.cohort.netChangeBounds, [-0.25, 0.5])
})

test('legacy delivery identity survives token annotations and additional revision metadata', t => {
  const store = database(t)
  const adoption = (receipt, id) => withMeasurement(event({ decision: 'adopted',
    injectionObservation: receipt }), { runId: id, before: false, after: true, extraCost: 5 })
  const first = observation()
  const { digest, ...payload } = adoption(first, runId)
  payload.experienceRef = { ...experienceRef, origin:'sample' }
  put(store, first, finalize(payload))
  const second = runId.replace(/1$/, '2')
  const annotated = observation({ actualTokens: 20, createdAt: '2026-08-20T00:00:00.000Z' })
  assert.throws(() => saveFeedback(store, adoption(annotated, second), annotated), /another measured run/)
  assert.equal(store.getByDigest(annotated.digest), undefined)
  const later = observation({ createdAt: '2026-08-20T00:01:00Z' })
  saveFeedback(store, adoption(later, second), later)
  assert.equal(reuseReport(store).summary.corrected, 2)
  const rollback = withMeasurement(event({ decision: 'rolled_back' }), { runId, after: false, extraCost: 0 })
  saveFeedback(store, rollback)
  const report = reuseReport(store)
  assert.equal(report.summary.corrected, 1)
  assert.equal(report.summary.rollbacks, 1)
  assert.equal(report.summary.observedCost, 10)
  assert.equal(report.decreasingCostRuns, 1)
})
