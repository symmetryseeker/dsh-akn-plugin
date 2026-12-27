import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { paired, score } from '../scripts/studies/live/score.mjs'
import { grade } from '../scripts/studies/live/protocol.mjs'

const folder = fileURLToPath(new URL('../scripts/studies/live/results/',import.meta.url))

test('published live trials regrade offline with complete paired blocks', () => {
  for (const split of ['discovery','holdout']) {
    const {arms,comparisons} = score(folder,split)
    for (const arm of Object.values(arms)) {
      assert.equal(arm.n,12)
      assert.equal(arm.pass+arm.failures.length,arm.n)
      assert.equal(arm.tokens.n+arm.missingUsage.length,arm.n)
    }
    for (const [label,c] of Object.entries(comparisons)) {
      const [after,before] = label.split('-')
      assert.equal(c.net,arms[after].pass-arms[before].pass)
      assert.equal(c.n,12)
    }
  }
})

test('same-prompt flips do not count as changes on different prompts', () => {
  const rows = [
    {id:1,arm:'B',promptHash:'x',pass:true},
    {id:1,arm:'C',promptHash:'x',pass:false},
    {id:2,arm:'B',promptHash:'y',pass:false},
    {id:2,arm:'C',promptHash:'z',pass:true},
  ]
  const diff = paired(rows,'B','C')
  assert.deepEqual(diff.flipsOnSamePrompt,[1])
  assert.equal(diff.net,0)
  assert.equal(diff.differentPromptNet,1)
  assert.throws(()=>paired(rows.slice(1),'B','C'))
})

test('an answer must match values, types, ordered lists and key set', () => {
  const expected = {n:2,ids:['a','b']}
  for (const bad of [null, [], {n:2}, {...expected,n:'2'}, {...expected,ids:['b','a']}, {...expected,extra:true}]) {
    assert.equal(grade(expected,bad).pass,false)
  }
})
