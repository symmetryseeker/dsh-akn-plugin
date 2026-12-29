import assert from 'node:assert/strict'
import test from 'node:test'
import { solve, minMatch } from './search.mjs'
import { replay } from './verify-path.mjs'
import { costUnits, denominator, runTrial } from './trial.mjs'
import { clock } from './material.mjs'
import { planFor, saved, taskCapsule } from './register.mjs'

const local = { start: () => false, read: () => 'reverse-match-v1' }
const detour = [
  '##########', '#        #', '#  $$$$  #', '#        #', '#   @    #',
  '#   ##   #', '#  ....  #', '#        #', '#        #', '##########',
]
const trapped = [
  '##########', '#        #', '# $$ $$  #', '#  #  #  #', '# ###### #',
  '#   @    #', '#   ##   #', '#  ....  #', '#        #', '##########',
]

test('the verifier rejects walls, out-of-bounds walks, chain pushes, invalid encodings and moves after success', () => {
  const row = ['#######','#@ $ .#','#     #','#######']
  assert.deepEqual(replay(row,'rRR',1), { passed: true, reason: 'solved', steps: 3, pushes: 2 })
  for (const [moves, reason] of [['l','blocked-step'], ['rr','wrong-action'], ['rRU!','bad-encoding'],
    ['rRRl','trailing-action'], ['rR','unfinished'], [null,'no-path']])
    assert.equal(replay(row,moves,1).reason, reason)
  assert.equal(replay(['@$.','   ','   '],'u',1).reason,'blocked-step')
  assert.equal(replay(['#######','#@$$..#','#######'],'R',2).reason,'blocked-push')
  assert.equal(replay(['#####','#.$@#','#####'],'L',1).passed,true)
  assert.throws(() => replay(row,'rRR'))
})

test('last permitted expansion counts, distinct targets are mandatory and a wall corner is terminal', () => {
  const row = ['#######','#@ $ .#','#     #','#######']
  assert.equal(solve(row, 'never', { ...local, limit: 1 }).outcome, 'budget')
  assert.equal(solve(row, 'never', { ...local, limit: 2 }).moves, 'rRR')
  assert.equal(minMatch([0,1], [[1,1],[9,4]]), 5)
  assert.equal(minMatch([0,1], [[1,1],[Infinity,Infinity]]), Infinity)
  assert.equal(solve(['#####','#$ .#','# @ #','#####'], 'never', local).expanded, 0)
  assert.equal(costUnits(512,true,true)/denominator, 0.015)
  assert.throws(() => costUnits(513,false,false))
})

test('stall reads preserve the original budget, skip an empty queue and cannot restart search', () => {
  assert.equal(solve(detour,'stall-8',{ ...local, limit: 21 }).readAt, null)
  const calls = []
  const after = solve(detour, 'stall-8', {
    ...local, limit: 22, read(at) { calls.push(at); return local.read() },
  })
  assert.deepEqual(calls, [21])
  assert.equal(after.expanded, 22)
  assert.equal(after.outcome, 'budget')
  assert.equal(solve(trapped,'never',local).expanded, 512)
  for (const [rule, expected] of [['immediate',0],['stall-8',12],['stall-32',67],['stall-128',163]]) {
    const row = solve(trapped, rule, local)
    assert.equal(row.outcome, 'exhausted')
    assert.equal(row.readAt, expected)
    assert.equal(row.expanded, expected)
  }
  assert.throws(() => solve(detour, 'immediate', { ...local, read: () => 'foreign' }))
})

// Exhaustive single-box oracle on primitive moves with a literal player
// position. No collapsing player regions, heuristic, or corner pruning.
function oracle(p, b, g) {
  const pending = [[p,b]], seen = new Set()
  while (pending.length) {
    const [p,b] = pending.pop()
    if (b === g) return true
    if (seen.has(p*9+b)) continue
    seen.add(p*9+b)
    for (const d of [-1,1,-3,3]) {
      const to = p+d, next = to === b ? b+d : b
      if (Math.min(to,next) < 0 || Math.max(to,next) >= 9) continue
      if (Math.abs(d) === 1 && (Math.floor(p/3) !== Math.floor(to/3) ||
        Math.floor(b/3) !== Math.floor(next/3))) continue
      pending.push([to,next])
    }
  }
  return false
}

test('both search modes agree with primitive reachability on all 504 one-box interiors', () => {
  let n = 0
  for (let p=0;p<9;p++) for (let b=0;b<9;b++) for (let g=0;g<9;g++) {
    if (new Set([p,b,g]).size < 3) continue
    const cells = Array(9).fill(' ')
    cells[p] = '@'; cells[b] = '$'; cells[g] = '.'
    const rows = ['#####', ...[0,3,6].map(i => '#' + cells.slice(i,i+3).join('') + '#'), '#####']
    const expected = oracle(p,b,g)
    for (const rule of ['never','immediate']) {
      const result = solve(rows, rule, local)
      assert.equal(result.outcome === 'solved', expected)
      assert.equal(replay(rows, result.moves, 1).passed, expected)
    }
    n++
  }
  assert.equal(n,504)
})

test('real local channel, direct trigger and forced immediate retrieval agree on a synthetic detour', t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(clock) })
  const plan = planFor(saved().index)
  const trial = (arm, rule, i) => runTrial(detour,rule,plan,taskCapsule(3000),
    '00000062-0000-4000-8000-00000000000' + i,arm)
  const x = trial('push','stall-32',1), p = trial('pull','immediate',2)
  const direct = solve(detour, 'stall-32', { ...local, start: risk => risk })
  assert.equal(x.search.risk,true)
  assert.ok(x.grade.passed && p.grade.passed)
  assert.deepEqual(x.search, direct)
  assert.deepEqual(x.search, p.search)
  assert.equal(x.packet.request, null)
  assert.equal(p.packet.request.trigger, 'agent')
  assert.equal(x.cost - p.cost, 512)
  const delayed = trial('pull','stall-32',3)
  assert.equal(delayed.search.readAt,45)
  assert.ok(delayed.grade.passed)
})
