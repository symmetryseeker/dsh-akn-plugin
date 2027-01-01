import assert from 'node:assert/strict'
import { test } from 'node:test'
import { boundChallengeUtility as bound } from '../packages/evaluation/src/challenge-bounds.ts'

const block = { id: 'x', opportunities: 8, both: 1, neither: 1, priorOnly: 2, contextualOnly: 2,
  reverted: 2, held: 1, extraCost: 1 }
const panel = { roster: ['x'], blocks: [block], correctValue: 1, wrongLoss: 2 }

test('all assignments of retain, hold and revert attain the reported sharp bounds', () => {
  let tables = 0, assignments = 0
  for (const [reward, penalty] of [[1,2],[3,1],[1,1]]) {
    for (let a=0;a<=7;a++) for (let b=0;b<=7-a;b++)
      for (let c=0;c<=7-a-b;c++) for (let d=0;d<=7-a-b-c;d++) {
        const rows = []
        for (const [n,prior,context] of [[a,reward,-penalty],[b,-penalty,reward],
          [c,reward,reward],[d,-penalty,-penalty]]) {
          for (let j=0;j<n;j++) rows.push([prior,context])
        }
        const extrema = new Map()
        function enumerate(i, reverted, held, value) {
          if (i===rows.length) {
            assignments++
            const key = reverted*10+held
            const [lo,hi] = extrema.get(key) ?? [Infinity,-Infinity]
            extrema.set(key,[Math.min(value,lo),Math.max(value,hi)])
            return
          }
          const [p,q] = rows[i]
          enumerate(i+1,reverted,held,value)
          enumerate(i+1,reverted+1,held,value+p-q)
          enumerate(i+1,reverted,held+1,value-q)
        }
        enumerate(0,0,0,0)
        for (const [key,[lower,upper]] of extrema) {
          const row = { ...block, priorOnly:a, contextualOnly:b, both:c, neither:d,
            reverted:Math.floor(key/10), held:key%10 }
          const result = bound({ ...panel, blocks:[row], correctValue:reward, wrongLoss:penalty })
          assert.deepEqual(result.gross,{lower,upper})
          assert.deepEqual(result.net,{lower:lower-1,upper:upper-1})
          tables++
        }
      }
  }
  assert.equal(tables,25938)
  assert.equal(assignments,1022286)
})

test('actions cannot move across source blocks and missing costs remain unpriced', () => {
  const first = { ...block, id:'a', priorOnly:2, contextualOnly:0, both:0, neither:0, held:0 }
  const other = { ...first, id:'b', priorOnly:0, contextualOnly:2, reverted:0, extraCost:null }
  const two = { ...panel, roster:['a','b'], blocks:[first,other] }
  assert.deepEqual(bound(two), { opportunities:16, challenged:4,
    gross:{lower:6,upper:6},cost:null,net:null })
  assert.deepEqual(bound(panel).net,{lower:-8,upper:7})
  for (const invalid of [[],[first],[first,first],[first,other,block]]) {
    assert.throws(()=>bound({...two,blocks:invalid}))
  }
  for (const patch of [{held:5},{reverted:-1},{opportunities:5},{both:1.2},{extraCost:-1}]) {
    assert.throws(()=>bound({...panel,blocks:[{...block,...patch}]}))
  }
  assert.throws(()=>bound({...panel,correctValue:Number.MAX_SAFE_INTEGER}))
})
