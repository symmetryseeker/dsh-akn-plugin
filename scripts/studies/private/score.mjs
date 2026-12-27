// Offline only. Regenerate inputs and grade the answers before counting any wins.
import assert from 'node:assert/strict'
import { readFileSync,existsSync } from 'node:fs'
import { resolve,join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { config,hash,grade,prompt } from '../hard/protocol.mjs'
import { assessPrivateIncrement } from '../../../dist/client.js'
import { flags } from '../hard/agent.mjs'
import { assessTraining,boundary,panels,primary,protocolHash,rows,training,types,view } from './common.mjs'

export const results = fileURLToPath(new URL('./results',import.meta.url))
const count = (rows,predicate) => rows.filter(predicate).length
const sum = values => values.reduce((a,b)=>a+b,0)
const numeric = n => Number.isSafeInteger(n) && n>=0
const measured = r => [r.input,r.cached,r.output].every(numeric)
const finished = r => r.status==='completed' || r.status==='no_shell'

export function checkRow(r,item,arm,control) {
  assert.equal(r?.id,item.id)
  assert.equal(r.arm,arm)
  const {context,...meta}=control
  for (const [k,v] of Object.entries(meta)) assert.deepEqual(r[k],v,k)
  assert.equal(r.promptHash,hash(prompt(item,context)))
  assert.ok(numeric(r.elapsedMs) && numeric(r.commands) && r.commands>=r.exits.length)
  assert.equal(r.successfulCommands,count(r.exits,x=>x===0))
  assert.equal(typeof r.computed,'boolean')
  assert.ok(!r.computed || r.successfulCommands>0)
  assert.ok(finished(r) || ['timeout','command_budget','infra_error'].includes(r.status))
  if (finished(r)) {
    assert.equal(r.status,r.successfulCommands?'completed':'no_shell')
    assert.ok(measured(r) && r.cached<=r.input && r.commands<=config.maxCommands)
  }
  if (r.status==='command_budget') assert.ok(r.commands>config.maxCommands)
  const check = grade(item.expected,r.answer)
  if (arm!=='T') assert.deepEqual(r.wrong,check.wrong)
  const correct = arm==='T'?assessTraining(item,r.answer):check.pass
  assert.equal(r.pass,r.status==='completed' && correct)
  return {...r,answerOnly:correct}
}

function index(records) {
  const byKey=new Map(records.map(r=>[r.id+'/'+r.arm,r]))
  assert.equal(byKey.size,records.length,'Duplicate task and arm')
  return byKey
}

export function verify(folder=results) {
  const read = name=>JSON.parse(readFileSync(join(folder,name+'.json'),'utf8'))
  const train=rows(folder,'train'), trial=rows(folder,'trial')
  const review=read('review'), cards=read('cards'), lock=read('trial.lock')
  const base=view(null,'generic')
  const trainIndex=index(train), trialIndex=index(trial)
  const trainingItems=[], checkedTrain=[]
  function verifyBatch(name,source,seeds) {
    assert.equal(new Set(source).size,source.length)
    const batch=source.flatMap(t=>seeds.map(seed=>training(t,seed)))
    assert.deepEqual(read(name),{types:source,tasks:hash(batch),view:hash(base),config,agent:hash(flags),cli:lock.cli})
    for (const item of batch) checkedTrain.push(checkRow(trainIndex.get(item.id+'/T'),item,'T',base))
    trainingItems.push(...batch)
  }
  verifyBatch('train.lock',types,[81,82])
  if (existsSync(join(folder,'extra.lock.json'))) verifyBatch('extra.lock',read('extra.lock').types,[83,84])
  assert.equal(train.length,trainingItems.length)
  for (const obj of [review,cards]) assert.deepEqual(Object.keys(obj).sort(),[...types].sort())
  for (const type of types) {
    const seed=review[type], card=cards[type]
    if (seed===null) { assert.equal(card,null); continue }
    const run=trainIndex.get(type+'-'+seed+'/T')
    assert.ok(run?.pass,'Selected training example must pass')
    if (card===null) continue // A failed retrieval stays in the denominator.
    const {family,query}=training(type,seed)
    assert.equal(card.titleAndIntendedUse,query)
    assert.deepEqual(card.taskFamilies,[family])
    assert.equal(card.riskClass,'read_only')
    assert.deepEqual(card.requiredCapabilities,[])
    assert.ok(card.safetyLabels.includes('unverified'))
    assert.equal(card.strategy,run.answer.lesson)
    assert.deepEqual(card[boundary],[run.answer.avoid])
  }
  const jobs=panels(cards)
  assert.equal(jobs.length,64)
  const unique=[...trainingItems,...jobs.map(j=>j.item)]
  for (const key of ['files','expected']) assert.equal(new Set(unique.map(t=>hash(t[key]))).size,unique.length,key)
  assert.match(lock.dist,/^[0-9a-f]{64}$/)
  assert.match(lock.cli,/^codex-cli /)
  assert.deepEqual(lock,{cases:hash(jobs),cards:hash(cards),train:hash(train),review:hash(review),config,
    agent:hash(flags),cli:lock.cli,script:protocolHash(),dist:lock.dist,tasks:64,calls:160})
  assert.equal(trial.length,lock.calls)
  const pairs=jobs.map(({item,order,controls})=>{
    const arms={}
    for (const arm of order) arms[arm]=checkRow(trialIndex.get(item.id+'/'+arm),item,arm,controls[arm])
    return {id:item.id,type:item.type,...arms}
  })
  return {train:checkedTrain,pairs}
}

function metrics(runs) {
  const known=runs.filter(measured)
  const total=field=>sum(known.map(r=>r[field]))
  const totalForAll=field=>sum(runs.map(r=>r[field]))
  const ms=runs.map(r=>r.elapsedMs).sort((a,b)=>a-b)
  const medianMs=(ms[Math.floor((ms.length-1)/2)]+ms[Math.floor(ms.length/2)])/2
  return {n:runs.length,pass:count(runs,r=>r.pass),answerOnly:count(runs,r=>r.answerOnly),
    status:Object.fromEntries([...Map.groupBy(runs,r=>r.status)].map(([k,v])=>[k,v.length])),
    noAnswer:count(runs,r=>r.answer===null),missingExits:count(runs,r=>r.commands>r.exits.length),
    misses:count(runs,r=>r.route==='miss'),medianMs,totalMs:sum(ms),bytes:totalForAll('contextBytes'),
    commands:totalForAll('commands'),commandError:count(runs,r=>r.exits.some(x=>x!==0)),
    computed:count(runs,r=>r.computed),missingUsage:runs.length-known.length,input:total('input'),
    cached:total('cached'),output:total('output'),uncachedPlusOutput:total('input')-total('cached')+total('output')}
}

export function contrast(pairs,control,treatment) {
  function flips(field,from,to) {
    return pairs.filter(p=>p[control][field]===from && p[treatment][field]===to).map(p=>p.id)
  }
  const wins=flips('pass',false,true), losses=flips('pass',true,false)
  const net=wins.length-losses.length
  const available=pairs.filter(p=>[control,treatment].every(a=>p[a].status!=='infra_error'))
  return {n:pairs.length,wins,losses,net,points:100*net/pairs.length,
    answerOnlyWins:flips('answerOnly',false,true),answerOnlyLosses:flips('answerOnly',true,false),
    samePrompt:count(pairs,p=>p[control].promptHash===p[treatment].promptHash),
    available:{n:available.length,net:count(available,p=>p[treatment].pass)-count(available,p=>p[control].pass)}}
}
function summary(pairs) {
  const arms=pairs.every(p=>p.M)?['G','P','M']:['G','P']
  return {arms:Object.fromEntries(arms.map(a=>[a,metrics(pairs.map(p=>p[a]))])),
    PvsG:contrast(pairs,'G','P'),
    ...(arms.includes('M')?{PvsM:contrast(pairs,'M','P'),MvsG:contrast(pairs,'G','M')}:{})}
}
export function score(folder=results) {
  const {train,pairs}=verify(folder)
  const byTemplate=Object.fromEntries(types.map(t=>[t,summary(pairs.filter(p=>p.type===t))]))
  // Descriptive sensitivity to the deliberate oversampling of two templates.
  const equalWeightPoints=sum(types.map(t=>byTemplate[t].PvsG.points))/types.length
  const omitTemplatePoints=Object.fromEntries(types.map(t=>[t,contrast(
    pairs.filter(p=>p.type!==t),'G','P').points]))
  // Post-run product check, separate from the prespecified task contrasts.
  // Treat generic text as fixed, hold cost at zero and link all uses of each template.
  const gate=assessPrivateIncrement(pairs.filter(p=>p.M).map(p=>({
    taskId:p.id,exposures:[p.type],genericPassed:p.G.pass,methodCardPassed:p.M.pass,privatePassed:p.P.pass,
    extraCostOverGeneric:0,extraCostOverMethodCard:0,hardFailure:false,
  })),{correction:1,regression:1})
  return {training:metrics(train),
    advisory:{decision:gate.decision,generic:gate.generic.grouped,methodCard:gate.methodCard.grouped},
    all:summary(pairs),focus:summary(pairs.filter(p=>primary.includes(p.type))),
    other:summary(pairs.filter(p=>!primary.includes(p.type))),
    byTemplate,sensitivity:{equalWeightPoints,omitTemplatePoints}}
}
if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url))
  console.log(JSON.stringify(score(process.argv[2]),null,2))
