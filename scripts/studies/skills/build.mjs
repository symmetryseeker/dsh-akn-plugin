import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {readFileSync,writeFileSync} from 'node:fs'
import {prepareScheduleAudit} from '../../../dist/client.js'
import {features} from '../portfolio/policy.mjs'
import {nodes,results,library,router,pick} from './policy.mjs'
import {construct} from './construct.mjs'

const path=k=>join(process.argv[2],k+'.json')
const read=k=>JSON.parse(readFileSync(path(k)))
const shops=read('shops'),history=read('history')
assert.equal(shops.length,242)
assert.equal(history.length,82)
const digest=b=>createHash('sha256').update(b).digest('hex')
const ranks=history.map((_,i)=>i)
const key=i=>digest('aen101/'+shops[i].name)+shops[i].name
ranks.sort((a,b)=>key(a)<key(b)?-1:Number(key(a)>key(b)))
const audit=(s,t)=>prepareScheduleAudit({routes:s.routes,times:t})
const offer=(host,id,order)=>({scope:host.scope,source:id,attempt:0,order})
const discovery=nodes.map(r=>results(ranks.slice(0,64).filter((_,i)=>i%4===r).map(i=>{
  const s=shops[i], host=audit(s,history[i])
  const costs=Array.from({length:324},(_,id)=>host.verify(offer(host,id,construct(s,id))).makespan)
  return {task:s.name,costs}
})))
const catalog=library(discovery,false)
assert.deepEqual(library(discovery,true),catalog)
const logs=[]
function prepare(i){
  const s=shops[i], task=s.name
  const host=audit(s,s.times)
  const truth=i<82?audit(s,history[i]):null
  const ids=[0,...catalog.union,...(truth?[]:[324,325,326])]
  const offers={},actual={},traces={}
  for(const id of ids){
    let d=host.beginBlockRepair(offer(host,id,construct(s,id)))
    let best=d,returned=0
    const steps=[]
    for(let k=1;k<=18;k++){
      const trial=d.advance('R')
      d=trial.draft
      steps.push([d.makespan,trial.status,trial.candidates,...trial.edits.map(e=>[e.machine,e.start,...e.jobs])])
      if(d.makespan<best.makespan){best=d; returned=k}
    }
    const order=best.order()
    const hash=digest(JSON.stringify(order))
    traces[id]={steps,hash}
    const checks=steps.filter(x=>x[1]!=='idle').length
    const cycles=steps.filter(x=>x[1]==='cycle').length
    const changes=steps.reduce((z,x)=>z+(x[1]==='applied'?x.length-3:0),0)
    offers[id]={forecast:best.makespan,returned,checks,cycles,changes}
    if(truth) actual[id]=truth.verify(offer(truth,id,order)).makespan
  }
  logs.push({task,traces})
  return {task,features:features(s).features,offers,...(truth?{actual}:{})}
}
const calibration=ranks.slice(64).map(prepare)
const choose=router(catalog,calibration)
const choices=[]
for(let i=82;i<242;i++){
  const {features:vector}=features(shops[i])
  const {near,menus}=choose(vector)
  const task=prepare(i)
  const selected=menus.map(group=>group.map(menu=>pick(task.offers,menu)))
  choices.push({...task,near,menus,selected})
}
for(const [name,rows] of Object.entries({discovery,calibration,choices,logs}))
  writeFileSync(path(name),'[\n'+rows.map(x=>JSON.stringify(x)).join(',\n')+'\n]\n')
writeFileSync(path('catalog'),JSON.stringify(catalog,null,2)+'\n')
const lock=Object.fromEntries(['shops','history','discovery','catalog','calibration','choices','logs']
  .map(k=>[k,digest(readFileSync(path(k)))]))
const dest=new URL('lock.json',import.meta.url)
if(process.argv[3]==='--freeze') writeFileSync(dest,JSON.stringify(lock,null,2)+'\n',{flag:'wx'})
else assert.deepEqual(lock,JSON.parse(readFileSync(dest)))
console.log(lock)
