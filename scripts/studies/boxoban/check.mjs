import assert from 'node:assert/strict'
import test from 'node:test'
import { pairedRouteDigest } from '../../../dist/client.js'
import { openChannel } from './channel.mjs'
import { inventory, layout } from './levels.mjs'
import { clock } from './material.mjs'
import { design, probability, rejectionFrontier } from './power.mjs'
import { planFor, registration, saved, taskCapsule } from './register.mjs'

test('offline reconstruction binds the complete design, calibration exclusions and 1000 task pairs', () => {
  const lock = saved()
  assert.deepEqual(registration(lock.index), lock)
  const plan = planFor(lock.index)
  assert.equal(plan.pools.flatMap(p => p.tasks).length, 1000)
  assert.equal(plan.pools.length, 998)
  assert.equal(plan.pools.filter(p => p.tasks.length === 2).length, 2)
  assert.equal(lock.index.calibrationPools, 997)
  plan.pools.reverse()
  assert.notEqual(pairedRouteDigest(plan), lock.pairedRouteDigest)
})

test('rotations, reflections, and different object positions do not create independent layouts', () => {
  const a = ['#. ', '  #', '# $']
  const b = ['# #', '   ', ' # ']
  const c = ['#  ', '   ', '   ']
  assert.equal(layout(a), layout(b))
  assert.notEqual(layout(a), layout(c))
  assert.deepEqual(inventory([a,c], [a,b]).excluded, [0])
  assert.deepEqual(inventory([], [a,b,c]).duplicates, [[0,1]])
})

test('final crossing probabilities match direct products and multinomial weights for every 32-pool outcome', () => {
  const n = 32, extra = 0.001
  const frontier = rejectionFrontier(n, extra)
  const { correction, regression, armCostCap, minimumNet } = design
  const offset = regression + armCostCap
  const factorial = [1]
  for (let i = 1; i <= n; i++) factorial.push(factorial[i-1] * i)
  let total = 0
  for (let losses = 0; losses <= n; losses++) for (let gains = 0; gains <= n-losses; gains++) {
    const ties = n - losses - gains
    let sum = 0
    for (const f of [1/32,1/16,1/8,1/4,1/2,3/4]) {
      const factor = score => 1 - f + f * (score - extra + offset) / (minimumNet + offset)
      sum += factor(correction)**gains * factor(-regression)**losses * factor(0)**ties
    }
    const pass = sum > 6 * 40
    assert.equal(gains >= frontier[losses], pass)
    const paths = factorial[n] / (factorial[gains] * factorial[losses] * factorial[ties])
    if (pass) total += paths * 0.6**gains * 0.15**losses * 0.25**ties
  }
  assert.ok(total > 0 && total < 1)
  assert.ok(Math.abs(probability(frontier,0.6,0.15) - total) < 1e-12)
  const large = rejectionFrontier(998, extra)
  assert.deepEqual([0,10,30,50].map(i => large[i]), [27,55,100,140])
  assert.equal(probability(large,1,0), 1)
  assert.equal(probability(large,0,1), 0)
})

test('synthetic trigger and silence use byte-identical evidence in isolated AEN channels', t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(clock) })
  const plan = planFor(saved().index)
  const capsule = taskCapsule(1001) // synthetic ID outside both splits
  const channels = [
    ['pull',true], ['push',true], ['push',false],
  ].map(([arm,risk], i) => {
    const c = openChannel(plan, capsule, '00000059-0000-4000-8000-00000008000' + i, arm, risk)
    t.after(c.close)
    return c
  })
  assert.deepEqual(channels.map(c => c.offered), [false,true,false])
  const [demand,pushed,fallback] = channels.map(c => c.read())
  assert.equal(pushed.request, null)
  assert.equal(fallback.request.trigger, 'agent')
  assert.equal(demand.request.trigger, 'agent')
  assert.deepEqual(demand.content, pushed.content)
  assert.deepEqual(fallback.content, pushed.content)
  assert.equal(demand.bytes, pushed.bytes)
  assert.equal(pushed.content.provenance.purpose, 'verify')
  assert.equal(pushed.content.sections.card.claim.declaredLevel, 'H0')
  assert.ok(pushed.bytes <= 16384)
  for (const channel of channels) assert.throws(() => channel.read(), /One read/)
})
