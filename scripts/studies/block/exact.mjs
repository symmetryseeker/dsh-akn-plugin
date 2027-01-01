// Reconstruct each returned schedule from the locked moves, then audit its DAG.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {prepareScheduleAudit} from '../../../dist/client.js'
import {generate} from '../dispatching/planner.mjs'

const load=k=>JSON.parse(readFileSync(join(process.argv[2],k+'.json')))
const shops=load('shops').slice(82), logs=load('edits').slice(328)
const outcomes=load('actual').rows, forest=load('forest')
for(const [i,s] of load('exact').entries()){
  const audit=prepareScheduleAudit({routes:s.routes,times:s.times})
  const verify=order=>audit.verify({scope:audit.scope,source:0,attempt:0,order}).makespan
  const initial=[0,1,2,3].map(r=>generate(shops[i],r,0))
  assert.deepEqual(initial.map(verify),outcomes[i].initial)
  const {changes,states}=logs[i]
  const costs=forest[i].terminal.map(j=>{
    const chain=[]
    for(let k=j;k;k=states[k][0]) if(states[k][3]===1) chain.push(k)
    const order=initial[0].map(row=>row.slice())
    for(const k of chain.reverse()) for(const [a,start,...jobs] of changes[k])
      order[a].splice(start,jobs.length,...jobs)
    return verify(order)
  })
  assert.deepEqual(costs,outcomes[i].costs)
}
console.log('Matched 4,480 returns and 640 starting schedules')
