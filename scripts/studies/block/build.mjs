// The planner has only coarse times on all 160 evaluation cases.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {prepareScheduleAudit} from '../../../dist/client.js'
import {generate} from '../dispatching/planner.mjs'
import {nodes,scope,fit} from './policy.mjs'

const path=k=>join(process.argv[2],k+'.json')
const load=k=>JSON.parse(readFileSync(path(k)))
const shops=load('shops'), truth=load('history')
assert.equal(shops.length,242)
assert.equal(truth.length,82)
const modes=['A','I','R']
const edits=[],cards=[],forest=[],choices=[]
function run(shop,rank,source,coarse,exact){
  const task=shop.name
  const order=generate(shop,source,0)
  const root=coarse.beginBlockRepair({scope:coarse.scope,source,attempt:0,order})
  const states=[[0,-1,root.makespan,0,0,0]], changes=[[]]
  const drafts=[root], early=[], terminal=[]
  function step(parent,mode){
    const trial=drafts[parent].advance(modes[mode])
    const {draft,status,candidates}=trial
    const id=drafts.push(draft)-1
    states.push([parent,mode,draft.makespan,status==='applied'?1:status==='idle'?0:-1,candidates,trial.edits.length])
    changes.push(trial.edits.map(e=>[e.machine,e.start,...e.jobs]))
    return id
  }
  const better=(a,b)=>states[b][2]<states[a][2]?b:a
  function walk(here,best,phase){
    for(let mode=0;mode<3;mode++){
      let pos=here,incumbent=best
      for(let i=0;i<6;i++){
        pos=step(pos,mode)
        incumbent=better(incumbent,pos)
      }
      if(phase===0) early.push(incumbent)
      if(phase===2) terminal.push(incumbent)
      else walk(pos,incumbent,phase+1)
    }
  }
  walk(0,0,0)
  assert.equal(states.length,235)
  let pos=0,best=0
  if(!exact){
    for(let t=0;t<6;t++){
      const options=[0,1,2].map(mode=>step(pos,mode))
      const valid=options.filter(i=>states[i][3]===1)
      pos=valid.length?valid.reduce(better):options[0]
      best=better(best,pos)
    }
    terminal.push(best)
  }
  edits.push({task,source,states,changes})
  if(exact){
    const cost=i=>exact.verify({scope:exact.scope,source,attempt:i,order:drafts[i].order()}).makespan
    return {scope,task,rank,source,features:root.features,initial:cost(0),
      early:early.map(cost),terminal:terminal.map(cost)}
  }
  return {task,features:root.features,states,terminal}
}

for(const [rank,times] of truth.entries()){
  const shop=shops[rank]
  const coarse=prepareScheduleAudit({routes:shop.routes,times:shop.times})
  const exact=prepareScheduleAudit({routes:shop.routes,times})
  cards.push(nodes.map(r=>run(shop,rank,r,coarse,exact)))
}
const policies=fit(cards)
for(const [i,shop] of shops.slice(82).entries()){
  const coarse=prepareScheduleAudit({routes:shop.routes,times:shop.times})
  const data=run(shop,i,0,coarse,null)
  forest.push(data)
  choices.push(policies.map(policy=>policy(data)))
}
for(const [key,rows] of Object.entries({edits,cards,forest,choices}))
  writeFileSync(path(key),'[\n'+rows.map(row=>JSON.stringify(row)).join(',\n')+'\n]\n')
const lock=Object.fromEntries(['shops','history','edits','cards','forest','choices'].map(k=>
  [k,createHash('sha256').update(readFileSync(path(k))).digest('hex')]))
const dest=new URL('lock.json',import.meta.url)
if(process.argv[3]==='--freeze') writeFileSync(dest,JSON.stringify(lock,null,2)+'\n',{flag:'wx'})
else assert.deepEqual(lock,JSON.parse(readFileSync(dest)))
console.log(lock)
