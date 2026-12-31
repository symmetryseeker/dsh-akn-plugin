import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CertifiedReviewWaves } from '../dist/client.js'

const digest = n => 'sha256:' + String(n).padStart(64,'0')
const scope = digest(8)
const uniform = Array.from({length:5}, () => [2,2])
function plan(weights = uniform, extra = {}) {
  return {scope, receiver:0, localTier:0, options:2, margin:0, order:'roster', fullAudit:false, limit:4,
    roster:weights.map((pair,i) => ({origin:digest(i), weights:pair})), ...extra}
}
const reply = (slot, sameAs = 0) => ({scope,slot,tier:0,sameAs})

test('a batch contains only inevitable reads, stopping even inside a possible later wave', () => {
  const a = new CertifiedReviewWaves(plan())
  assert.deepEqual(a.step(scope),{kind:'read',slots:[1,2]})
  assert.deepEqual(a.step(scope,[reply(1),reply(2)]),{kind:'decided',reference:0})
  const b = new CertifiedReviewWaves(plan())
  b.step(scope)
  assert.deepEqual(b.step(scope,[reply(1),reply(2,null)]),{kind:'read',slots:[3]})
  assert.deepEqual(b.step(scope,[reply(3,2)]),{kind:'read',slots:[4]})
  assert.deepEqual(b.step(scope,[reply(4,3)]),{kind:'decided',reference:2})
  assert.throws(() => b.step(scope),/closed/)
})

test('no speculative reads on inadequate budget, complete audit in one wave, zero reads when already safe', () => {
  for (const [limit,fullAudit] of [[1,false],[3,true]]) {
    const run = new CertifiedReviewWaves(plan(uniform,{limit,fullAudit}))
    assert.deepEqual(run.step(scope),{kind:'defer',reason:'budget'})
    assert.throws(() => run.step(scope),/closed/)
  }
  const frozen = plan(uniform,{fullAudit:true})
  const run = new CertifiedReviewWaves(frozen)
  frozen.limit = 0
  const step = run.step(scope)
  assert.deepEqual(step,{kind:'read',slots:[1,2,3,4]})
  step.slots.length = 0
  assert.deepEqual(run.step(scope,[1,2,3,4].map(i => reply(i))),{kind:'decided',reference:0})
  const zero = new CertifiedReviewWaves(plan(uniform,{margin:8,limit:0}))
  assert.deepEqual(zero.step(scope),{kind:'decided',reference:0})
})

test('failure, revoked scope and malformed or leaking batches never release a decision', () => {
  for (const batch of [[],[reply(1)],[reply(1),reply(1)],[reply(2),reply(1)],[reply(1),reply(2),reply(3)],
    [reply(1,2),reply(2)],[reply(1),{...reply(2),label:0}],[reply(1),{...reply(2),scope:digest(9)}]]) {
    const run = new CertifiedReviewWaves(plan())
    run.step(scope)
    assert.throws(() => run.step(scope,batch))
    assert.throws(() => run.step(scope),/closed/)
  }
  const a = new CertifiedReviewWaves(plan())
  a.step(scope)
  assert.deepEqual(a.step(null,[reply(1),reply(2)]),{kind:'defer',reason:'scope'})
  assert.throws(() => a.step(scope),/closed/)
})

// Exhaust all raw answer and tier assignments. A single possible winner ends
// serial inspection. Its shortest distance in this tree bounds safe batching.
test('each wave is exactly the shortest distance to a decisive prefix under all suffixes', () => {
  let leaves = 0
  for (const profile of [uniform,[[0,0],[1,4],[2,2],[0,3],[3,1]]]) {
    for (const options of [2,3]) for (const receiver of [0,1,2,3,4]) for (const order of ['max_weight','roster']) {
      const config = plan(profile,{receiver,order,options,localTier:receiver%2,margin:receiver%3})
      const ids = [0,1,2,3,4].filter(i => i !== receiver)
      if (order !== 'roster') ids.sort((a,b) => Math.max(...profile[b])-Math.max(...profile[a]) || a-b)
      const votes = Array(5)
      votes[receiver] = [0,config.localTier]
      function tree(d) {
        if (d === 4) {
          leaves++
          const score = Array(options).fill(0)
          votes.forEach(([v,t],i) => {score[v] += profile[i][t]})
          const high = Math.max(...score)
          const answer = high <= score[0]+config.margin ? 0 : votes.find(([v]) => score[v] === high)[0]
          return {wins:new Set([answer]),distance:0}
        }
        const wins = new Set(), children = []
        for (let v=0;v<options;v++) for (let t=0;t<2;t++) {
          votes[ids[d]] = [v,t]
          const next = tree(d+1)
          for (const x of next.wins) wins.add(x)
          children.push({v,t,next})
        }
        return {wins,children,distance:wins.size===1 ? 0 : 1+Math.min(...children.map(c=>c.next.distance))}
      }
      function check(node, history, seen) {
        const run = new CertifiedReviewWaves(config)
        let step = run.step(scope)
        for (const batch of history) step = run.step(scope,batch)
        const start = seen.size - 1
        if (!node.distance) {
          assert.equal(step.kind,'decided')
          assert.ok(node.wins.has(seen.get(step.reference)))
          return
        }
        assert.deepEqual(step,{kind:'read',slots:ids.slice(start,start+node.distance)})
        function visit(at,batch,known) {
          if (batch.length===node.distance) return check(at,[...history,batch],known)
          for (const {v,t,next} of at.children) {
            const ref = [...known].find(([,x]) => x === v)?.[0] ?? null
            const i = ids[known.size-1]
            visit(next,[...batch,{scope,slot:i,tier:t,sameAs:ref}],new Map(known).set(i,v))
          }
        }
        visit(node,[],seen)
      }
      check(tree(0),[],new Map([[receiver,0]]))
    }
  }
  assert.equal(leaves,31040)
})
