import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PairedProbeAllocation } from '../dist/client.js'

const edge = 'sha256:' + 'a'.repeat(64)
const other = 'sha256:' + 'b'.repeat(64)
function calibration() {
  return Array.from({ length: 16 }, () => ({ n: 0, corrected: 0, regressed: 0 }))
}
const batch = (batch, receipt = null) => ({ edge, batch, cells: [1, 2, 1, 3], receipt })
const probe = (batch, change) => ({ edge, batch, slot: 0, change })

test('only a due common probe alters the adaptive allocation, never the frozen control', () => {
  const initial = calibration()
  const sim = new PairedProbeAllocation(edge, initial)
  initial[1].corrected = 100
  const first = batch(0)
  assert.deepEqual(sim.allocate(first), { probe: 0, fixed: 1, adaptive: 1 })
  first.cells[0] = 3
  assert.equal(sim.allocate(batch(1)).adaptive, 1)
  const win = batch(2, probe(0, 'corrected'))
  assert.deepEqual(sim.allocate(win), { probe: 0, fixed: 1, adaptive: 2 })
  assert.throws(() => sim.allocate(win))
  assert.deepEqual(sim.allocate(batch(3, probe(1, 'regressed'))), { probe: 0, fixed: 1, adaptive: 1 })
})

test('early, absent, misrouted, repeated, off-probe and extra data cannot advance the replay', () => {
  const sim = new PairedProbeAllocation(edge, calibration())
  const valid = probe(0, 'neutral')
  assert.throws(() => sim.allocate(batch(0, valid)))
  sim.allocate(batch(0))
  sim.allocate(batch(1))
  for (const bad of [
    batch(2), batch(3, valid), batch(2, { ...valid, edge: other }), batch(2, { ...valid, slot: 1 }),
    batch(2, probe(1, 'neutral')), { ...batch(2, valid), edge: other },
    { ...batch(2, valid), answer: 0 }, { ...batch(2, valid), cells: [0, 2, 3, 16] },
  ]) assert.throws(() => sim.allocate(bad))
  assert.equal(sim.allocate(batch(2, valid)).fixed, 1)
  assert.throws(() => sim.allocate(batch(3, valid)))
  const bad = calibration()
  bad[0].regressed = 1
  assert.throws(() => new PairedProbeAllocation(edge, bad))
})

test('exact smoothed ordering, including negative utilities, ties and a neutral update', () => {
  const prior = calibration()
  prior[1] = { n: 1, corrected: 0, regressed: 1 }
  prior[2] = { n: 10, corrected: 0, regressed: 2 }
  prior[3] = { n: 2, corrected: 0, regressed: 2 }
  const sim = new PairedProbeAllocation(edge, prior)
  assert.equal(sim.allocate(batch(0)).adaptive, 1)
  sim.allocate(batch(1))
  assert.deepEqual(sim.allocate(batch(2, probe(0, 'neutral'))), { probe: 0, fixed: 1, adaptive: 2 })
})
