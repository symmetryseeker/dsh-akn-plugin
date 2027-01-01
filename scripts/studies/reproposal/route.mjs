// Offline only. No test labels in these inputs. Commit the schedules before panel access.
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { prepareReproposals } from '../../../dist/client.js'
import { assessBatchSeparation } from '../../../packages/evaluation/src/batch-separation.ts'

const root = process.argv[2]
const load = f => JSON.parse(readFileSync(join(root, f+'.json')))
const save = (f,x) => {
  const bytes = JSON.stringify(x)+'\n'
  writeFileSync(join(root, f+'.json'), bytes)
  return createHash('sha256').update(bytes).digest('hex')
}
const levels = [80,95,110,125], states = ['baseline','epoch01']
const dev = load('calibration'), inputs = load('inputs')
const spec = { batchSize:40, marginBps:25, criticalMicros:{lower:2544161,upper:2544162} }
assert.equal(dev.y.length,800)
function fit(state,level) {
  const history = dev.reports[state].flatMap((rows,i)=>{
    if (level && levels[i%4]!==level) return []
    const logp = rows[0].map((_,j)=>Math.log(Math.max(1,rows.reduce((a,r)=>a+r[j],0))/5e6))
    return [{logp,v:dev.votes[i],y:dev.y[i]}]
  })
  assert.equal(history.length,level?200:800)
  let best, loss = Infinity
  for(const model of [.25,.5,1,2,4]) for(const vote of [0,.25,.5,1,2,4]){
    let nll = 0
    for(const {logp,v,y} of history){
      const scores = logp.map((p,j)=>model*p+vote*v[j])
      const c = Math.max(...scores)
      nll += c + Math.log(scores.reduce((s,x)=>s+Math.exp(x-c),0)) - scores[y]
    }
    const cost = Math.round(1e6*nll)
    if(cost<loss) { best={model,vote}; loss=cost }
  }
  return best
}

const params = {}, jobs = []
for(const state of states){
  assert.equal(inputs[state].length,4000)
  params[state] = {
    pooled:fit(state),
    contexts:levels.map(context=>({context,weights:fit(state,context)})),
  }
  for(let b=0;b<100;b++){
    const rows = inputs[state].slice(40*b,40*b+40)
      .map((reports,i)=>({item:40*b+i,context:levels[i%4],reports}))
    const plan = prepareReproposals({sources:[0,1,2,3,4],budget:10,rows,...params[state]})
    jobs.push({state,b,plan})
  }
}
const requests = save('requests',jobs.map(({state,b,plan})=>[state,b,plan.requests]))
const panels = load('panels')
const choices = jobs.map(({state,b,plan})=>[state,b,plan.resolve(item=>({item,counts:panels[item]}))])
const decisions = save('decisions',choices)
const diagnostics = {}
for(const s of states){
  diagnostics[s]={}
  for(const arm of ['limited','majority','fixed','pooled']){
    const capacities = choices.filter(([state])=>state===s).map(([,b,rows])=>({
      id:String(b),possibleGains:rows.filter(r=>r.reopened!==r[arm]).length,
    }))
    const {status,gainCap,activeBatches,firstAboveUpper} = assessBatchSeparation({
      ...spec,roster:capacities.map(r=>r.id),capacities,
    })
    diagnostics[s][arm]={status,gainCap,activeBatches,firstAboveUpper}
  }
}
const lock = { params, requests, decisions, diagnostics }
const path = new URL('lock.json',import.meta.url)
if (process.argv[3]==='--freeze') writeFileSync(path,JSON.stringify(lock,null,2)+'\n',{flag:'wx'})
else assert.deepEqual(lock,JSON.parse(readFileSync(path)))
console.log({requests,decisions})
for(const s of states) console.table(diagnostics[s])
