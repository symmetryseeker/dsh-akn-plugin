import assert from 'node:assert/strict'
import test from 'node:test'
import { pairedRouteDigest } from '../../../dist/client.js'
import { clock, hash } from './material.mjs'
import { planFor, taskCapsule } from './register.mjs'
import { runTrial } from './trial.mjs'
import { ledger } from './checkpoint.mjs'

test('isolated ledger preserves offer, silent fallback and no retrieval with no model injections', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(clock) })
  const rows = [
    '##########', '#        #', '#  $$$$  #', '#        #', '#   @    #',
    '#   ##   #', '#  ....  #', '#        #', '#        #', '##########',
  ]
  const fixtures = [rows, rows.with(5, '#        #'), rows.with(5, '#        #')]
  const plan = planFor({ duplicates: [], testCount: fixtures.length, excluded: [] })
  const tasks = plan.pools.flatMap(p => p.tasks)
  const capsules = tasks.map((task, i) => {
    const c = taskCapsule(4000+i)
    Object.assign(task, { taskDigest: hash(['synthetic', i]), capsuleDigest: c.digest })
    return c
  })
  const pairs = tasks.map((task, i) => {
    const run = arm => runTrial(fixtures[i], ['stall-32','immediate','never'][i], plan,
      capsules[i], task[arm + 'Id'], arm)
    return [run('pull'), run('push')]
  })
  const book = ledger(plan, pairedRouteDigest(plan), pairs[0][0].packet.content.provenance.contentDigest)
  t.after(book.close)
  assert.throws(() => book.finish())
  await assert.rejects(book.seal(tasks[1], capsules[1], ...pairs[1]))
  await assert.rejects(book.seal(tasks[0], capsules[0], ...pairs[0].toReversed()))
  for (const [i, task] of tasks.entries()) await book.seal(task, capsules[i], ...pairs[i])
  const report = book.finish()
  assert.deepEqual(report.counts, {
    pairs: 3, corrected: 0, regressed: 0, missingLabels: 0, missingCosts: 0,
    silent: 2, delivered: 1, unknownDelivery: 0, incompleteLookups: 0, adverse: 0,
  })
  assert.deepEqual(book.finish(), report)
})
