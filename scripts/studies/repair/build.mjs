import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {prepareScheduleAudit} from '../../../dist/client.js'
import {generate} from '../dispatching/planner.mjs'
import {policies,sources,scope} from './policy.mjs'

const path=k=>join(process.argv[2],k+'.json')
const load=k=>JSON.parse(readFileSync(path(k)))
const shops=load('shops'), truth=load('history')
assert.equal(shops.length,242)
assert.equal(truth.length,82)
const offer=(host,source,order)=>({scope:host.scope,source,attempt:0,order})
const start=(shop,host,r)=>host.beginRepair(offer(host,r,generate(shop,r,0)))

function train(shop,rank){
  const task=shop.name
  const predicted=prepareScheduleAudit({routes:shop.routes,times:shop.times})
  const exact=prepareScheduleAudit({routes:shop.routes,times:truth[rank]})
  const states=sources.map(r=>start(shop,predicted,r))
  const score=(draft,r)=>exact.verify(offer(exact,r,draft.order())).makespan
  let checks=0
  const cards=[]
  for(let step=0;step<6;step++){
    const complete=states.every(d=>d?.options.length===2)
    const group=[]
    for(const r of sources){
      const d=states[r]
      if(!d) continue
      const children=d.options.map(o=>d.apply(o))
      checks+=children.length
      if(complete) group.push({scope,task,source:r,rank,step,
        features:d.options.flatMap(o=>o.features),actual:[d,...children].map(x=>score(x,r))})
      states[r]=children.length===2&&children[1].makespan<children[0].makespan?children[1]:children[0]
    }
    if(complete) cards.push(group)
  }
  return {name:task,checks,cards}
}

const calibration=shops.slice(0,82).map(train)
const deciders=policies(calibration)
const forest=[],choices=[]
for(const shop of shops.slice(82)){
  const host=prepareScheduleAudit({routes:shop.routes,times:shop.times})
  const hash=order=>createHash('sha256').update(JSON.stringify(order)).digest('hex')
  const originals=new Set(sources.flatMap(r=>sources.map(q=>hash(generate(shop,r,q)))))
  const trees=sources.map(r=>{
    const tree=Array(128).fill(null)
    function visit(d,i){
      const novel=Number(!originals.has(hash(d.order())))
      const options=i<64?d.options:[]
      tree[i]=[d.makespan,novel,...options.flatMap(o=>[o.machine,o.position,...o.features])]
      options.forEach((o,k)=>visit(d.apply(o),2*i+k))
    }
    visit(start(shop,host,r),1)
    return tree
  })
  forest.push({name:shop.name,trees})
  choices.push(sources.map(r=>deciders[r](shop.name,trees[r])))
}
for(const [key,rows] of Object.entries({calibration,forest,choices}))
  writeFileSync(path(key),'[\n'+rows.map(row=>JSON.stringify(row)).join(',\n')+'\n]\n')
const lock=Object.fromEntries(['shops','history','calibration','forest','choices'].map(k=>
  [k,createHash('sha256').update(readFileSync(path(k))).digest('hex')]))
const dest=new URL('lock.json',import.meta.url)
if(process.argv[3]==='--freeze') writeFileSync(dest,JSON.stringify(lock,null,2)+'\n',{flag:'wx'})
else assert.deepEqual(lock,JSON.parse(readFileSync(dest)))
console.log(lock)
