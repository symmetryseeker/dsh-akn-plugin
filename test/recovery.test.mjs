import assert from 'node:assert/strict'
import test from 'node:test'
import { assessPrivateIncrement, assessReadOnlyRecovery, planReadOnlyInspection } from '../dist/client.js'

const costs = { correction: 1, regression: 1 }
function row(id, changes = {}) {
  return {
    taskId: id, exposures: [id], firstPassed: false, independentPassed: false,
    privatePassed: true, sharedPassed: true, privateExtraCost: 0, sharedExtraCost: 0,
    ...changes,
  }
}

test('a retry win needs independent controls and survives removing a shared source', () => {
  const assess = list => assessReadOnlyRecovery(list, costs)
  assert.equal(assess([]).mode, 'independent')
  assert.equal(assess([row('a')]).mode, 'independent')
  const wins = [row('a'), row('b')]
  assert.equal(assess(wins).mode, 'private')
  assert.equal(assess(wins.map(r=>({...r, independentPassed:true}))).mode, 'independent')
  assert.equal(assess(wins.map(r=>({...r, privateExtraCost:1}))).mode, 'independent')
  assert.equal(assess(wins.map(r=>({...r, exposures:['same']}))).mode, 'independent')
  const joined = assess([...wins,row('bridge',{firstPassed:true,exposures:['a','b']})])
  assert.equal(joined.mode, 'independent')
  assert.equal(joined.opportunities, 2)
  assert.equal(joined.local.grouped.net, 2)
})

test('peer needs incremental gains over private after its own costs and regressions', () => {
  const wins = [row('a'),row('b'),row('c',{privatePassed:false}),row('d',{privatePassed:false})]
  const assess = list => assessReadOnlyRecovery(list, costs)
  assert.equal(assess(wins).mode,'private_and_peer')
  assert.equal(assess([...wins,row('e',{sharedPassed:false})]).mode,'private')
  assert.equal(assess(wins.map(r=>({...r,sharedExtraCost:1}))).mode,'private')
  assert.equal(assess(wins.map(r=>({...r,firstPassed:true}))).mode,'independent')
  assert.equal(assess(wins.map(r=>({...r,privatePassed:false}))).mode,'independent')
})

test('ambiguous or incomplete recovery records fail validation', () => {
  assert.throws(()=>assessReadOnlyRecovery([row('x'),row('x')], costs))
  for (const invalid of [
    {taskId:' '}, {taskId:' x'}, {exposures:['']}, {exposures:undefined},
    {firstPassed:0}, {sharedPassed:null}, {privatePassed:'false'}, {independentPassed:undefined},
    {sharedExtraCost:Infinity}, {privateExtraCost:-1},
  ]) assert.throws(()=>assessReadOnlyRecovery([row('x',invalid)], costs))
})

test('two-command inspection reserves one computation and bounds the sample', () => {
  const budget = {riskClass:'read_only',remainingCommands:2,guideBytes:100,dataBytes:401,previewBytes:500}
  const hint = planReadOnlyInspection(budget)
  assert.equal(hint.sampleBytes,400)
  assert.equal(hint.reservedForComputation,1)
  for (const skip of [
    {riskClass:'external_write'}, {remainingCommands:1}, {remainingCommands:3},
    {guideBytes:0}, {guideBytes:500}, {dataBytes:400},
  ]) assert.equal(planReadOnlyInspection({...budget,...skip}),undefined)
  for (const bad of [
    {guideBytes:-1}, {remainingCommands:2.5}, {dataBytes:NaN},
    {dataBytes:Number.MAX_SAFE_INTEGER}, {previewBytes:0},
  ]) assert.throws(()=>planReadOnlyInspection({...budget,...bad}))
})

test('private guidance must beat both generic advice and a format-matched method card', () => {
  const win = taskId => ({ taskId, exposures:[taskId], hardFailure:false,
    genericPassed:false, methodCardPassed:false, privatePassed:true,
    extraCostOverGeneric:0, extraCostOverMethodCard:0 })
  const assess = rows => assessPrivateIncrement(rows,{correction:1,regression:1})
  const wins = [win('a'),win('b')]
  assert.equal(assess([]).decision,'shadow')
  assert.equal(assess(wins).decision,'eligible')
  const tie = assess(wins.map(r=>({...r,methodCardPassed:true})))
  assert.equal(tie.generic.decision,'eligible')
  assert.equal(tie.methodCard.grouped.net,0)
  assert.equal(tie.decision,'shadow')
  assert.equal(assess(wins.map(r=>({...r,genericPassed:true}))).decision,'shadow')
  assert.equal(assess(wins.map(r=>({...r,exposures:['same']}))).decision,'shadow')
  assert.equal(assess(wins.map(r=>({...r,extraCostOverMethodCard:1}))).decision,'shadow')
  assert.equal(assess(wins.map(r=>({...r,extraCostOverGeneric:2}))).decision,'rollback')
  assert.equal(assess(wins.map(r=>({...r,hardFailure:true}))).decision,'rollback')
  assert.throws(()=>assess([win('a'),win('a')]))
  for (const patch of [{taskId:' '},{privatePassed:1},{methodCardPassed:undefined},{genericPassed:null},
    {exposures:['']},{hardFailure:0},{extraCostOverGeneric:-1},{extraCostOverMethodCard:NaN}])
    assert.throws(()=>assess([{...win('a'),...patch}]))
})
