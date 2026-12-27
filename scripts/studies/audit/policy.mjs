import assert from 'node:assert/strict'
import {probeUtilityBounds} from '../../../packages/client/src/window.ts'
import {deliveredPeriods,estimateAuditTotal} from '../../../packages/client/src/audit.ts'
import {nodes} from './inputs.mjs'

export const fields=['biased','bounded','mix','ipw','uniform']
export const arms=['local','random','pooled',...fields,'arrival','ttl','prefix','adaptive']
const options=['local','ttl','ipw','prefix','arrival']
const sum=xs=>xs.reduce((a,b)=>a+b,0)

// Environment: produce three separate interfaces. No bias ranks or outcomes
// for unobserved labels leave this function.
function disclose(examples){
  const ordered=examples.slice().sort((a,b)=>b.bias-a.bias||a.tie-b.tie)
  const sample=rows=>rows.slice().sort((a,b)=>a.audit-b.audit)
  const top=ordered.slice(0,4)
  const visible=({gold,predictions})=>({gold,predictions})
  return {
    preferred:examples.map(x=>({predictions:x.predictions,gold:top.includes(x)?x.gold:null})),
    locked:ordered.slice(0,2).map(visible),
    sampled:sample(ordered.slice(2)).slice(0,2).map(visible),
    uniform:sample(examples).slice(0,4).map(visible),
  }
}

function feedback({preferred,locked,sampled,uniform},n){
  const byPeer=nodes.map(j=>{
    const v=({predictions:p,gold:y})=>p[j]===y?(p[n]===y?0:1):p[n]===y?-1.5:0
    const {observed,lower}=probeUtilityBounds(preferred.map(({predictions:p,gold:label})=>
      ({own:p[n],assisted:p[j],label})),1.5)
    const a=locked.map(v),b=sampled.map(v)
    return {biased:observed,bounded:lower,mix:sum(a)+sum(b),
      ipw:estimateAuditTotal(a,b,8),uniform:estimateAuditTotal([],uniform.map(v),8)}
  })
  return Object.fromEntries(fields.map(k=>[k,byPeer.map(x=>x[k])]))
}

export function observe(env){
  return env.map(group=>group.map(({examples,jitter},n)=>({jitter,scores:feedback(disclose(examples),n)})))
}

// Validate the estimator separately from routing. No complete scores are returned.
export function enumerate(env){
  for(const group of env)for(const [n,{examples}] of group.entries()){
    const ordered=examples.slice().sort((a,b)=>b.bias-a.bias||a.tie-b.tie)
    for(const j of nodes)if(j!==n){
      const vals=ordered.map(({predictions:p,gold:y})=>p[n]===y?(p[j]===y?0:-1.5):Number(p[j]===y))
      let total=0
      for(let a=2;a<8;a++)for(let b=a+1;b<8;b++)
        total+=estimateAuditTotal(vals.slice(0,2),[vals[a],vals[b]],8)
      assert.equal(total,15*sum(vals))
    }
  }
}

function positive(keys,score,fallback){
  let best=0,which=fallback
  for(const key of keys){
    const v=score(key)
    if(v>best){best=v;which=key}
  }
  return which
}

export function route(records,delay){
  const actions=[]
  for(let t=0;t<records.length;t++){
    const block=nodes.map(n=>{
      const arrivals=records.slice(0,t).map((g,e)=>e+(delay==='jitter'?g[n].jitter:delay))
      const periods=(rule,width=2)=>deliveredPeriods(arrivals,t,rule,width)
      const value=(e,j,key)=>records[e][n].scores[key][j]
      const choose=(events,key)=>positive(nodes,j=>sum(events.map(e=>value(e,j,key))),n)
      const recent=periods('recent')
      const a={local:n,random:-1,pooled:4}
      for(const key of fields)a[key]=choose(recent,key)
      for(const rule of ['arrival','ttl','prefix'])a[rule]=choose(periods(rule),'ipw')
      const available=periods('recent',4)
      const which=positive(options,k=>sum(available.map(e=>value(e,actions[e][n][k],'ipw'))),'local')
      a.adaptive=a[which]
      if(delay===1)assert.ok(a.ipw===a.arrival&&a.ipw===a.ttl)
      if(delay===3)assert.equal(a.ttl,n)
      if(!recent.length)assert.ok(arms.slice(3).every(k=>a[k]===n))
      return a
    })
    actions.push(block)
  }
  return actions
}

export const compact=actions=>actions.map(group=>group.map(a=>arms.map(k=>a[k])))
export const signature=records=>records.map(g=>g.map(r=>[r.jitter,...fields.map(k=>r.scores[k].map(v=>2*v))]))
