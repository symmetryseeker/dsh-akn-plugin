import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { config,grade,hash } from '../scripts/studies/hard/protocol.mjs'
import { assessTraining,rows,make,training,view,panels,boundary } from '../scripts/studies/private/common.mjs'
import { score,checkRow,contrast,results } from '../scripts/studies/private/score.mjs'

test('training needs both a correct answer and a retrospective. Trial grading rejects those extra fields',()=>{
  const example=rows(results,'train').find(r=>r.pass)
  const [type,seed]=example.id.split('-')
  const item=training(type,Number(seed))
  assert.ok(assessTraining(item,example.answer))
  assert.equal(assessTraining(item,{...example.answer,lesson:'  '}),false)
  assert.equal(assessTraining(item,{...example.answer,avoid:null}),false)
  assert.equal(assessTraining(item,{...example.answer,extra:'more'}),false)
  assert.deepEqual(grade(item.expected,example.answer),{pass:false,wrong:['extra']})
})

test('private and method treatments hold generic advice, metadata and task files fixed',()=>{
  const cards=JSON.parse(readFileSync(join(results,'cards.json')))
  const jobs=panels(cards)
  assert.equal(new Set(jobs.map(j=>j.item.id)).size,64)
  assert.equal(jobs.filter(j=>j.controls.M).length,32)
  for (const {item,controls} of jobs) {
    assert.ok(item.seed>=85)
    assert.deepEqual(controls.G,view(null,'generic'))
    const [generic,particular]=JSON.parse(controls.P.context)
    assert.deepEqual([generic],JSON.parse(controls.G.context))
    assert.deepEqual(particular,cards[item.type])
    if (!controls.M) continue
    const [base,method]=JSON.parse(controls.M.context)
    assert.deepEqual(base,generic)
    assert.notEqual(method.strategy,particular.strategy)
    assert.deepEqual({...method,strategy:particular.strategy,[boundary]:particular[boundary]},particular)
  }
})

test('raw answer, prompt, usage, commands and status are checked independently of the saved pass flag',()=>{
  const row=rows(results,'trial').find(r=>r.arm==='G' && r.pass)
  const [type,seed]=row.id.split('-')
  const item=make(type,Number(seed))
  const validate=patch=>checkRow({...row,...patch},item,'G',view(null,'generic'))
  assert.ok(validate({}).pass)
  for (const patch of [{answer:{}},{promptHash:hash('changed')},{cached:row.input+1},
    {status:'no_shell'},{commands:config.maxCommands+1},{pass:false},{successfulCommands:0}])
    assert.throws(()=>validate(patch))
  const gap=validate({status:'no_shell',pass:false,successfulCommands:0,exits:[],computed:false})
  assert.ok(gap.answerOnly && !gap.pass)
})

test('pairing preserves both directions and keeps unavailable calls in the original denominator',()=>{
  const record=(pass,status='completed')=>({pass,answerOnly:pass,status,promptHash:'same'})
  const pairs=[{id:'a',G:record(false),P:record(true)},{id:'b',G:record(true),P:record(false)},
    {id:'c',G:record(true),P:record(false,'infra_error')}]
  const delta=contrast(pairs,'G','P')
  assert.deepEqual(delta.wins,['a'])
  assert.deepEqual(delta.losses,['b','c'])
  assert.equal(delta.samePrompt,3)
  assert.equal(delta.net,-1)
  assert.deepEqual(delta.available,{n:2,net:0})
})

test('published private study regenerates all tasks, prompts, scopes, denominators and paired scores offline',()=>{
  const {training,all,focus,other,byTemplate,advisory}=score()
  assert.deepEqual([training.n,training.pass],[12,11])
  assert.equal(all.arms.G.n+all.arms.P.n+focus.arms.M.n,160)
  assert.equal(Object.keys(byTemplate).length,6)
  assert.deepEqual([all.arms.G.pass,all.arms.P.pass],[57,63])
  assert.deepEqual([focus.arms.G.pass,focus.arms.M.pass,focus.arms.P.pass],[25,30,31])
  assert.deepEqual([focus.PvsM.wins.length,focus.PvsM.losses.length],[2,1])
  assert.equal(advisory.decision,'shadow')
  assert.equal(advisory.methodCard.worstLeaveOneOut,-1)
  assert.equal(all.PvsG.net,focus.PvsG.net+other.PvsG.net)
  assert.equal(focus.PvsG.net,focus.PvsM.net+focus.MvsG.net)
  assert.equal(all.PvsG.samePrompt+focus.PvsM.samePrompt,0)
})
