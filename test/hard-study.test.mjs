import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { analyze, inspect, summarize } from '../scripts/studies/hard/score.mjs'
import { makeViews } from '../scripts/studies/hard/context.mjs'
import { extension, selected } from '../scripts/studies/hard/cases.mjs'

const folder = fileURLToPath(new URL('../scripts/studies/hard/results/',import.meta.url))

test('screening excludes outages and keeps a deterministic minimum failure rate', () => {
  const trial = (type,status='completed') => ({type,status,pass:false})
  assert.deepEqual(selected([trial('archive'),trial('archive','infra_error')]),[])
  assert.deepEqual(selected([trial('archive'),trial('archive'),trial('trace'),trial('trace')]),['trace','archive'])
})

test('a fresh retry, not the initial failure, is the comparison for private recovery', () => {
  function result(pass, tokens) {
    return {pass,status:'completed',input:tokens,cached:0,output:1,commands:1,contextBytes:0,elapsedMs:100}
  }
  const blocks = [
    {id:'already',A:result(true,5),R:result(false,10),B:result(true,15),C:result(true,20)},
    {id:'easy',A:result(false,5),R:result(true,10),B:result(true,15),C:result(false,20)},
    {id:'hard',A:result(false,5),R:result(false,10),B:result(true,15),C:result(true,20)},
  ]
  const {arms,paired} = summarize(blocks)
  assert.equal(arms.A.cumulative,1)
  assert.equal(arms.R.cumulative,2)
  assert.equal(arms.B.cumulative,3)
  assert.equal(arms.B.policy.calls,5)
  assert.equal(arms.B.policy.uncachedPlusOutput,3*6+2*16)
  assert.equal(paired['B-R'].all.net,2)
  assert.deepEqual(paired['B-R'].afterFailure,{corrected:['hard'],regressed:[],net:1})
  assert.deepEqual(paired['C-B'].afterFailure.regressed,['easy'])
})

test('published recovery blocks regrade with fresh prompts, distinct splits and matched controls', () => {
  const study = analyze(folder)
  const held = analyze(folder,['holdout'])
  assert.deepEqual(held.selection,study.selection)
  assert.ok(study.types.every(t=>extension.includes(t) && study.screen[t]<=2))
  assert.deepEqual(Object.keys(held.summary.arms),['A','R','B','C','G','X','Y'])
  assert.deepEqual(Object.keys(study.summary.arms),['A','R','B','C'])
  for (const {summary} of [study,held]) {
    for (const [name,arm] of Object.entries(summary.arms)) {
      assert.ok(arm.formed>=arm.pass && arm.formed<=summary.n)
      assert.equal(arm.policy.calls,summary.n+(name==='A'?0:summary.failed.length))
      assert.equal(arm.cumulative,summary.arms.A.pass+arm.recoveries.length)
      assert.ok(arm.answerOnly.pass>=arm.pass)
      assert.ok(arm.answerOnly.cumulative>=arm.cumulative)
      assert.ok(arm.answerOnly.withoutSuccessfulCommand.every(id=>arm.missingCommandEvents.includes(id)))
    }
  }
  const materials = JSON.parse(readFileSync(join(folder,'materials.json'),'utf8'))
  const views = makeViews(study.types,materials)
  const blocks = inspect(folder,'pilot',study.types,views)
  for (const b of blocks) {
    assert.equal(b.A.promptHash,b.R.promptHash)
    assert.ok(b.B.contextBytes>0 && b.C.contextBytes>b.B.contextBytes)
    const v=views[b.type]
    assert.equal(JSON.parse(v.C.context)[0].strategy,materials[b.type].local.strategy)
    assert.equal(JSON.parse(v.C.context)[1].strategy,materials[b.type].peer.strategy)
  }
})
