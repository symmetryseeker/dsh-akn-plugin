import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ShadowJudgmentReview } from '../dist/client.js'

const scope = 'sha256:'+'a'.repeat(64)
const other = 'sha256:'+'b'.repeat(64)
const votes = {options:10,choices:[0,0,0,1,1],strong:31}
const packet = (index,receipt=null) => ({scope,index,votes,receipt})
const prior = (a,b) => Array.from({length:a+b},(_,i) => ({votes,outcome:i<a?0:1}))

test('shadow review can retain every local answer despite a leading peer group', () => {
  const run = new ShadowJudgmentReview(scope,prior(6,5))
  const r = run.review(packet(0))
  assert.deepEqual(r.unguarded,[0,0,0,0,0])
  assert.deepEqual(r.adaptive,votes.choices)
  assert.deepEqual(r.frozen,votes.choices)
  assert.equal(r.probe,true)
  const clear = new ShadowJudgmentReview(scope,prior(1,18))
  assert.deepEqual(clear.review(packet(0)).adaptive,[1,1,1,1,1])
})

test('a held-out probe can change subsequent decisions only at its scheduled arrival', () => {
  const run = new ShadowJudgmentReview(scope,prior(1,1))
  const win = {scope,index:0,outcome:1}
  assert.throws(() => run.review(packet(0,win)))
  for(let i=0;i<8;i++) assert.deepEqual(run.review(packet(i)).adaptive,votes.choices)
  for(const r of [null,{...win,index:4},{...win,scope:other},{...win,outcome:2}])
    assert.throws(() => run.review(packet(8,r)))
  const first = run.review(packet(8,win))
  assert.deepEqual(first.frozen,votes.choices)
  assert.deepEqual(first.unguarded,[1,1,1,1,1])
  assert.throws(() => run.review(packet(9,win)))
  for(let i=9;i<12;i++) run.review(packet(i))
  assert.throws(() => run.review(packet(12,win)))
  const second = run.review(packet(12,{...win,index:4}))
  assert.deepEqual(second.adaptive,[1,1,1,1,1])
  assert.deepEqual(second.frozen,votes.choices)
})

test('a review rejects outcome leakage, cross-scope replay and noncanonical agreement IDs', () => {
  const run = new ShadowJudgmentReview(scope,prior(10,1))
  for (const change of [{scope:other},{index:1},{answer:1},{votes:{...votes,labels:[1]}},
    {votes:{...votes,choices:[0,0,2,1,2]}},{votes:{...votes,strong:32}}])
    assert.throws(() => run.review({...packet(0),...change}))
  assert.deepEqual(run.review(packet(0)).adaptive,[0,0,0,0,0])
})
