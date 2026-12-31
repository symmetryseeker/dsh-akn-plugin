import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CertifiedWeightedReview } from '../dist/client.js'

const id = n => 'sha256:' + String(n).padStart(64, '0')
const scope = id(8)
function make(weights, overrides = {}) {
  return {
    scope, receiver: 4, options: 3, limit: 4, localTier: 0, fullAudit: false, margin: 1, order: 'max_weight',
    roster: weights.map((weights, i) => ({origin:id(i), weights})), ...overrides,
  }
}
const response = (slot, sameAs, tier = 0) => ({scope,slot,tier,sameAs})
const profile = [[0,1],[2,2],[0,2],[1,0],[0,1]]

test('equality at the local margin is safe, while full audit cannot silently stop or spend past budget', () => {
  const row = make(profile,{margin:6,limit:0})
  assert.deepEqual(new CertifiedWeightedReview(row).step(scope), {kind:'decided',reference:4})
  const audit = new CertifiedWeightedReview({...row,fullAudit:true})
  assert.deepEqual(audit.step(scope), {kind:'defer',reason:'budget'})
  assert.throws(() => audit.step(scope), /closed/)
  const full = new CertifiedWeightedReview({...row,limit:4,fullAudit:true})
  let s = full.step(scope)
  for (const slot of [1,2,0,3]) {
    assert.deepEqual(s,{kind:'read',slot})
    s = full.step(scope,response(slot,4))
  }
  assert.deepEqual(s,{kind:'decided',reference:4})
})

test('an unread zero-weight voter can still settle a nonlocal tie by original model order', () => {
  const run = new CertifiedWeightedReview(make([[0,0],[5,5],[5,5],[0,0],[0,0]]))
  assert.equal(run.step(scope).slot,1)
  assert.equal(run.step(scope,response(1,null)).slot,2)
  assert.deepEqual(run.step(scope,response(2,null)),{kind:'read',slot:0})
  assert.deepEqual(run.step(scope,response(0,2)),{kind:'decided',reference:2})
})

test('the selector rejects stale, duplicated, missing or revealing receipts and never reopens a closed review', () => {
  const row = make(profile,{fullAudit:true})
  assert.throws(() => new CertifiedWeightedReview({...row,roster: Array(5).fill(row.roster[0])}))
  assert.throws(() => new CertifiedWeightedReview({...row,localTier:2}))
  assert.throws(() => new CertifiedWeightedReview({...row,answers:[1,2]}))
  const run = new CertifiedWeightedReview(row)
  assert.equal(run.step(scope).slot,1)
  assert.deepEqual(run.step(null,response(1,4)),{kind:'defer',reason:'scope'})
  assert.throws(() => run.step(scope),/closed/)
  for (const r of [undefined,response(2,4),response(1,0),{...response(1,4),scope:id(9)},
    {...response(1,4),answer:1},{...response(1,4),correct:true}]) {
    const trial = new CertifiedWeightedReview(row)
    trial.step(scope)
    assert.throws(() => trial.step(scope,r))
    assert.throws(() => trial.step(scope,response(1,4)),/closed/)
  }
  const limited = new CertifiedWeightedReview({...row,options:2})
  limited.step(scope)
  limited.step(scope,response(1,null))
  assert.throws(() => limited.step(scope,response(2,null)),/distinct/)
})

// Independent brute force over raw answer IDs, both tiers and ALL unread
// suffixes. For each reachable prefix check both soundness and earliest stopping.
test('certificate equals exhaustive completion sets for binary and ternary panels', () => {
  let leaves = 0, checks = 0
  for (const weights of [profile,[[3,2],[1,4],[0,0],[5,1],[1,3]]]) {
    for (const options of [2,3]) for (const receiver of [0,1,2,3,4]) for (const order of ['roster','max_weight']) {
      const plan = make(weights,{options,receiver,order,localTier:receiver%2,margin:receiver%3})
      const slots = [0,1,2,3,4].filter(i => i !== receiver)
      if (order === 'max_weight') slots.sort((a,b) => Math.max(...weights[b])-Math.max(...weights[a]) || a-b)
      const ballots = Array(5).fill(null)
      ballots[receiver] = [0,plan.localTier]
      function all(depth) {
        if (depth === 4) {
          leaves++
          const scores = Array(options).fill(0)
          ballots.forEach(([v,t],i) => { scores[v] += weights[i][t] })
          const high = Math.max(...scores)
          const decided = high <= scores[0]+plan.margin ? 0 : ballots.find(([v]) => scores[v] === high)[0]
          return {wins:new Set([decided])}
        }
        const wins = new Set(), children = []
        for (let v=0;v<options;v++) for (let t=0;t<2;t++) {
          ballots[slots[depth]] = [v,t]
          const node = all(depth+1)
          for (const w of node.wins) wins.add(w)
          children.push({v,t,node})
        }
        return {wins,children}
      }
      function inspect(node, path) {
        checks++
        const run = new CertifiedWeightedReview(plan)
        let s = run.step(scope)
        const read = new Map([[receiver,0]])
        path.forEach(({v,t},depth) => {
          const i = slots[depth]
          const same = [...read].find(([,x]) => x === v)?.[0] ?? null
          s = run.step(scope,response(i,same,t))
          read.set(i,v)
        })
        if (node.wins.size === 1) {
          assert.equal(s.kind,'decided')
          assert.ok(node.wins.has(read.get(s.reference)))
        } else {
          assert.deepEqual(s,{kind:'read',slot:slots[path.length]})
          for (const {v,t,node:child} of node.children) inspect(child,[...path,{v,t}])
        }
      }
      inspect(all(0),[])
    }
  }
  assert.equal(leaves, 20*(4**4+6**4))
  assert.ok(checks > 1000)
})
