import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {preparePriorityLibrary,priorityCardDigest as identify} from '../../../dist/client.js'

const hash=x=>'sha256:'+createHash('sha256').update(JSON.stringify(x)).digest('hex')
export const nodes=[0,1,2,3]
export const scale=(value,base)=>Math.floor((2_000_000*value+base)/(2*base))
export function results(tasks){
  const losses=tasks[0].costs.map((_,k)=>tasks.reduce((z,t)=>z+scale(t.costs[k],t.costs[0]),0))
  const rules=losses.map((_,i)=>i).slice(1).sort((a,b)=>losses[a]-losses[b]||a-b).slice(0,6)
  return {tasks,rules}
}
export function library(discovery,echo){
  const scope=hash('aen101/jssp/frozen-v1')
  const roots=discovery.flatMap(({tasks,rules},source)=>{
    const evidence=hash(tasks)
    return rules.map((rule,rank)=>({kind:'discovery',scope,source,rank,rule,evidence}))
  })
  const cards=[...roots]
  if(echo) for(const root of roots){
    const relay={kind:'relay',scope,source:(root.source+1)%4,parent:identify(root)}
    cards.push(relay,{...relay,source:(root.source+2)%4,parent:identify(relay)})
  }
  const listed=new Set(cards.map(identify))
  const readable=new Set([...listed,...roots.map(c=>c.evidence)])
  const windows=nodes.map(receiver=>{
    const lib=preparePriorityLibrary(cards,scope,receiver,
      ()=>({scope,receiver,listed,readable,withdrawn:new Set()}))
    const {personal,mixed}=lib.snapshot()
    for(const c of [...personal,...mixed]) assert.ok(lib.reopen(c.origin))
    return {personal,mixed}
  })
  return {windows,union:[...new Set(roots.map(c=>c.rule))].sort((a,b)=>a-b)}
}

export function pick(offers,menu){
  return menu.reduce((chosen,k)=>offers[k].forecast<offers[chosen].forecast?k:chosen)
}

function combinations(ids,calibration){
  const candidates=[],sorted=[...ids].sort((a,b)=>a-b)
  for(const a of sorted) for(const b of sorted) if(b>a) for(const c of sorted) if(c>b){
    const menu=[0,a,b,c]
    const loss=calibration.map(h=>scale(h.actual[pick(h.offers,menu)],h.actual[0]))
    candidates.push({menu,loss})
  }
  return indices=>{
    let best=Infinity, out
    for(const {menu,loss} of candidates){
      const sum=indices.reduce((z,i)=>z+loss[i],0)
      if(sum<best){best=sum;out=menu}
    }
    return out
  }
}

export function router(catalog,calibration){
  const all=calibration.map((_,i)=>i)
  const pools=catalog.windows.map(({personal,mixed})=>{
    const d=combinations(mixed.map(x=>x.rule),calibration)
    return {d,p:combinations(personal.map(x=>x.rule),calibration),f:d(all)}
  })
  const central=combinations(catalog.union,calibration)
  return features=>{
    const distance=calibration.map(h=>h.features.reduce((z,x,i)=>z+Math.abs(x-features[i]),0))
    const near=[...all].sort((a,b)=>distance[a]-distance[b]||
      (calibration[a].task<calibration[b].task?-1:Number(calibration[a].task>calibration[b].task))).slice(0,8)
    const pooled=central(near)
    const menus=pools.map(({d,p,f})=>[d(near),p(near),f,pooled,[0,324,325,326],[0]])
    return {near,menus}
  }
}
