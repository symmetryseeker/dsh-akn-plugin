import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { protocols, route } from './simulate.mjs'

const path = file => new URL(file, import.meta.url)
const read = file => readFileSync(path(file), 'utf8').replaceAll('\r\n', '\n')
const checkSet = process.argv.includes('--check')
const pilot = JSON.parse(read('panel.json'))
const data = checkSet ? JSON.parse(read('check.json')) : pilot
const count = checkSet ? 132 : 36
if (checkSet) {
  const seen = new Set(pilot.flatMap(t => t.tickets.map(x => x.item)))
  assert.ok(data.every(t => t.tickets.every(x => !seen.has(x.item))))
  for (const t of data) assert.deepEqual(t.facts, pilot.find(p => p.scope === t.scope).facts)
  const used = new Set(read('../transfer/evidence/primary.csv').trim().split('\n').slice(1).map(s => s.split(',')[2]))
  assert.deepEqual(new Set([...seen, ...data.flatMap(t => t.tickets.map(x => x.item))]), used)
}
const reference = new Map(read('../transfer/evidence/diagnostic.csv').trim().split('\n').slice(1).map(row => {
  const [repo, scope, item, peer, arm, defer, valid, component, joint] = row.split(',')
  return [[repo, scope, item, peer, arm].join('|'), [+defer, +valid, +component, +joint]]
}))
assert.equal(new Set(data.map(t => t.scope)).size, 9)
assert.equal(new Set(data.flatMap(t => t.facts.map(f => f.evidence))).size, 72)
assert.equal(new Set(data.flatMap(t => t.tickets.map(x => x.item))).size, count)
assert.equal(reference.size, 576)
const scenarios = [{type: 'clean'}]
for (const type of ['single', 'linked', 'hidden', 'withdraw']) {
  for (const subject of 'ABCD') {
    for (const index of (['single', 'withdraw'].includes(type) ? [0, 1] : [0])) {
      scenarios.push({type, subject, index})
    }
  }
}

for (const subject of ['AB','AC','AD','BC','BD','CD']) scenarios.push({ type: 'swap', subject })
const empty = () => ({ correct: 0, wrong: 0, deferred: 0, addedCorrect: 0, addedWrong: 0, badRule: 0 })
const sum = (obj, other) => {
  for (const [key, value] of Object.entries(other)) obj[key] = (obj[key] ?? 0) + value
}
const results = []
for (const fault of scenarios) {
  const check = new Map()
  for (const protocol of protocols) {
    const { name } = protocol
    const block = { ...empty(), messages: 0, bytes: 0, records: 0, votes: 0, asks: 0, notices: 0 }
    const groups = {}
    const scores = []
    for (const t of data) {
      const { decisions, traffic } = route(t, protocol, fault)
      assert.equal(decisions.length, t.tickets.length * 4)
      sum(block, traffic)
      const group = groups[t.repo] ??= empty()
      const truth = new Map(t.facts.map(x => [x.subject, x.value]))
      assert.equal(truth.size, 4)
      assert.equal(new Set(truth.values()).size, 4)
      assert.ok(t.facts.every(x => x.value === truth.get(x.subject)))
      for (const {peer, item, predicted, action, resident} of decisions) {
        const target = t.tickets.find(x => x.item === item).target
        const key = [t.repo, t.scope, item, peer].join('|')
        assert.match(predicted, /^[A-D]?$/)
        const deferred = action === null
        const correct = !deferred && target === predicted && action === truth.get(target)
        const wrong = !deferred && !correct
        const obs = { correct: +correct, wrong: +wrong, deferred: +deferred,
          addedCorrect: +(correct && !resident), addedWrong: +(wrong && !resident),
          badRule: +(!deferred && action !== truth.get(predicted)) }
        sum(block, obs)
        sum(group, obs)
        if (name === 'local') check.set(key, action)
        if (check.get(key) !== null) assert.equal(action, check.get(key))
        if (!checkSet && fault.type === 'clean' && ['local', 'push', 'directory', 'pull'].includes(name)) {
          const arm = name === 'local' ? name : 'verified'
          assert.deepEqual([+deferred, +!!predicted, +(target === predicted), +correct], reference.get(key + '|' + arm))
        }
        scores.push(action)
      }
    }
    if (name === 'push') check.set('matched', scores)
    if (name === 'directory' || name === 'pull') assert.deepEqual(scores, check.get('matched'))
    if (fault.type === 'clean' && name === 'agree3') check.set('three', scores)
    if (fault.type === 'clean' && name === 'unique3') assert.deepEqual(scores, check.get('three'))
    if (['single','linked','withdraw','hidden'].includes(fault.type) && name === 'unique3') assert.equal(block.badRule,0)
    assert.equal(block.correct + block.wrong + block.deferred, count * 4)
    const baseline = results[0] ?? block
    assert.equal(block.correct - block.addedCorrect, baseline.correct)
    assert.equal(block.wrong - block.addedWrong, baseline.wrong)
    const net = cost => block.addedCorrect - cost * block.addedWrong
    const byRepo = Object.fromEntries(Object.entries(groups).map(([k,g]) => [k, g.addedCorrect - 3*g.addedWrong]))
    results.push({ fault: fault.type, subject: fault.subject ?? '-', provider: fault.index ?? '-',
      name, ...block, net1: net(1), net3: net(3), net5: net(5), ...byRepo,
      worstLeaveOneOut3: net(3) - Math.max(...Object.values(byRepo)) })
  }
}
const fields = Object.keys(results[0])
const csv = [fields.join(','), ...results.map(r => fields.map(f => r[f]).join(','))].join('\n') + '\n'
const file = checkSet ? 'check-results.csv' : 'results.csv'
if (process.argv.includes('--write')) writeFileSync(path(file), csv)
else assert.equal(read(file) === csv, true, 'Architecture replay changed')
console.table(results.slice(0, protocols.length).map(({name, correct, wrong, deferred, net1, net3, net5, messages, records, bytes, worstLeaveOneOut3}) =>
  ({name, correct, wrong, deferred, net1, net3, net5, messages, records, bytes, worstLeaveOneOut3})))
console.log('Verified', results.length, 'protocol/scenario combinations on',count*4,'shared decisions.')
