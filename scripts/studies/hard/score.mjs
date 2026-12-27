import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { config, empty, grade, hash, prompt } from './protocol.mjs'
import { batch, singles, combinations, extension, selected, task } from './cases.mjs'
import { flags } from './agent.mjs'
import { makeViews } from './context.mjs'
import { rows } from './execute.mjs'
import { extend } from './candidate.mjs'
import { assessReadOnlyRecovery, planReadOnlyInspection } from '../../../dist/client.js'

const count = (a,fn)=>a.filter(fn).length
const total = (a,fn)=>a.reduce((sum,r)=>sum+fn(r),0)
const pick = (a,fn)=>a.filter(fn).map(r=>r.id)
function completeShape(expected,answer) {
  if (Number.isInteger(expected)) return Number.isInteger(answer)
  if (Array.isArray(expected)) return Array.isArray(answer) && answer.every(x=>typeof x==='string')
  return !!answer && typeof answer==='object' && !Array.isArray(answer) &&
    Object.keys(answer).length===Object.keys(expected).length &&
    Object.entries(expected).every(([key,x])=>completeShape(x,answer[key]))
}

function check(item,r,view) {
  assert.equal(r.type,item.type)
  assert.equal(r.promptHash,hash(prompt(item,view.context)))
  assert.equal(r.contextBytes,Buffer.byteLength(view.context))
  assert.equal(r.contextHash,hash(view.context))
  assert.deepEqual(r.sections,view.sections)
  assert.equal(r.route,view.route)
  assert.ok(['completed','timeout','command_budget','no_shell','infra_error'].includes(r.status))
  for (const v of [r.elapsedMs,r.commands,r.successfulCommands]) assert.ok(Number.isSafeInteger(v) && v>=0)
  assert.ok(r.successfulCommands<=r.commands)
  if (r.exits) assert.equal(r.exits.filter(n=>n===0).length,r.successfulCommands)
  if (r.status==='completed') {
    assert.ok(r.successfulCommands>0 && r.commands<=config.maxCommands)
    for (const v of [r.input,r.cached,r.output]) assert.ok(Number.isSafeInteger(v) && v>=0)
    assert.ok(r.input>=r.cached)
  }
  const verdict = grade(item.expected,r.answer)
  assert.deepEqual(r.wrong,verdict.wrong)
  assert.equal(r.pass,r.status==='completed' && verdict.pass)
  return {...r,answerCorrect:verdict.pass,formed:r.status==='completed' && completeShape(item.expected,r.answer)}
}

export function inspect(folder,phase,types,views) {
  const lock = JSON.parse(readFileSync(join(folder,phase+'.lock.json'),'utf8'))
  const initial = JSON.parse(readFileSync(join(folder,'screen.lock.json'),'utf8'))
  assert.equal(lock.cli,initial.cli)
  const source = name=>readFileSync(new URL(name+'.mjs',import.meta.url),'utf8')
  if (phase==='joint') assert.equal(lock.script,initial.script)
  if (!['screen','joint'].includes(phase)) {
    assert.equal(lock.script,hash(['protocol','cases','agent','execute'].map(source)))
  }
  if (phase==='pilot' || phase==='holdout') {
    const pilot = JSON.parse(readFileSync(join(folder,'pilot.lock.json'),'utf8'))
    assert.match(lock.builds[0],/^[a-f0-9]{64}$/)
    assert.equal(lock.builds[0],pilot.builds[0])
  }
  const arms = Object.keys(views[types[0]])
  const jobs = batch(phase,types,arms)
  assert.equal(lock.phase,phase)
  assert.deepEqual(lock.types,types)
  assert.deepEqual(lock.arms,arms)
  assert.equal(lock.tasks,hash(jobs))
  assert.equal(lock.agent,hash(flags))
  assert.equal(lock.views,hash(views))
  assert.deepEqual(lock.config,config)
  const data = rows(folder,phase)
  assert.equal(data.length,jobs.length*arms.length)
  return jobs.map(({item,order})=>{
    const trials = data.filter(r=>r.id===item.id)
    assert.deepEqual(trials.map(r=>r.arm).sort(),[...order].sort(),'Missing or repeated attempt '+item.id)
    return {id:item.id,type:item.type,...Object.fromEntries(trials.map(r=>[r.arm,check(item,r,views[item.type][r.arm])]))}
  })
}

export function summarize(blocks) {
  const failed = blocks.filter(b=>!b.A.pass)
  const summary = {n:blocks.length,failed:failed.map(b=>b.id),arms:{},paired:{}}
  for (const arm of ['A','R','B','C','G','X','Y'].filter(g=>blocks.every(b=>b[g]))) {
    const runs = blocks.map(b=>b[arm])
    const usage = runs.filter(r=>[r.input,r.cached,r.output].every(Number.isInteger))
    const recoveries = arm==='A' ? [] : pick(failed,b=>b[arm].pass)
    const policy = blocks.flatMap(b=>b.A.pass || arm==='A' ? [b.A] : [b.A,b[arm]])
    const known = policy.filter(r=>[r.input,r.cached,r.output].every(Number.isInteger))
    summary.arms[arm] = {
      pass: count(runs,r=>r.pass), formed:count(runs,r=>r.formed), recoveries,
      answerOnly:{
        pass:count(runs,r=>r.answerCorrect),
        cumulative:count(blocks,b=>b.A.answerCorrect || b[arm].answerCorrect),
        withoutSuccessfulCommand:pick(runs,r=>r.answerCorrect && !r.successfulCommands),
      },
      missingCommandEvents:pick(runs,r=>r.exits && r.commands!==r.exits.length),
      cumulative:blocks.length-failed.length+recoveries.length,
      infra:pick(runs,r=>r.status==='infra_error'), measured:usage.length,
      input:total(usage,r=>r.input),cached:total(usage,r=>r.cached),output:total(usage,r=>r.output),
      uncachedPlusOutput:total(usage,r=>r.input-r.cached+r.output),
      commands:total(runs,r=>r.commands),elapsedMs:total(runs,r=>r.elapsedMs),
      contextBytes:total(runs,r=>r.contextBytes),
      policy:{calls:policy.length,commands:total(policy,r=>r.commands),
        elapsedMs:total(policy,r=>r.elapsedMs),missingUsage:policy.length-known.length,
        uncachedPlusOutput:total(known,r=>r.input-r.cached+r.output),
        contextBytes:total(policy,r=>r.contextBytes)},
    }
  }
  for (const [a,b] of [['A','R'],['R','B'],['B','C'],['R','C'],['R','G'],['B','X'],['C','Y'],['G','X'],['X','Y']]) {
    if (!summary.arms[b]) continue
    const compare = data=>({
      corrected:pick(data,x=>!x[a].pass && x[b].pass),
      regressed:pick(data,x=>x[a].pass && !x[b].pass),
      net:count(data,x=>x[b].pass)-count(data,x=>x[a].pass),
    })
    summary.paired[b+'-'+a] = {all:compare(blocks),afterFailure:compare(failed)}
  }
  return summary
}

export function choose(pilot) {
  const history = pilot.map(({id,type,A,R,B,C})=>({
    taskId:id,exposures:[type],firstPassed:A.pass,independentPassed:R.pass,
    privatePassed:B.pass,sharedPassed:C.pass,privateExtraCost:0,sharedExtraCost:0,
  }))
  const {mode,opportunities,local,peer} = assessReadOnlyRecovery(history,{correction:1,regression:1})
  const arm = {independent:'R',private:'B',private_and_peer:'C'}[mode]
  return {mode,arm,opportunities,local:local.grouped,peer:peer.grouped}
}

export function analyze(folder,phases=['pilot','holdout']) {
  assert.ok(phases.length && phases.every(p=>['pilot','holdout'].includes(p)))
  const materials = JSON.parse(readFileSync(join(folder,'materials.json'),'utf8'))
  for (const name of extension) {
    const item = task(name,1)
    for (const source of ['local','peer']) {
      const card = materials[name][source]
      assert.equal(card.strategy,item[source].strategy)
      assert.equal(card.titleAndIntendedUse,item[source].title)
      assert.equal(card.safetyLabels.includes('one-hop-peer'),source==='peer')
      assert.ok(card.safetyLabels.includes('unverified'))
    }
  }
  const screening = []
  for (const [phase,types] of [['screen',singles],['joint',combinations],['extension',extension]]) {
    const views = Object.fromEntries(types.map(type=>[type,{A:empty}]))
    screening.push(...inspect(folder,phase,types,views))
  }
  const types = selected(screening.map(b=>b.A))
  const views = makeViews(types,materials)
  const pilot = inspect(folder,'pilot',types,views)
  const selection = choose(pilot)
  const blocks = phases.flatMap(p=>{
    if (p==='pilot') return pilot
    const candidate = structuredClone(views)
    extend(candidate,planReadOnlyInspection)
    return inspect(folder,p,types,candidate)
  })
  assert.equal(new Set(blocks.map(b=>b.id)).size,blocks.length)
  const screen = Object.fromEntries([...singles,...combinations,...extension].map(t=>[t,
    count(screening,b=>b.type===t && b.A.pass)]))
  return {screen,types,selection,summary:summarize(blocks),byType:Object.fromEntries(types.map(t=>[t,
    summarize(blocks.filter(b=>b.type===t))]))}
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const folder = process.argv[2] ?? fileURLToPath(new URL('./results/',import.meta.url))
  console.log(JSON.stringify(analyze(folder,process.argv[3] ? [process.argv[3]] : undefined),null,2))
}
