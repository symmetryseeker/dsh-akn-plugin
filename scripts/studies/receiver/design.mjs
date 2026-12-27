import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {hash} from '../science/design.mjs'
import {inspectCandidate,reviewCandidate,transferScore} from '../../../packages/client/src/receiver.ts'

export const nodes=['MQ','OQ','MC','OC']
export const others=n=>nodes.filter(x=>x!==n)
export const dict=(keys,fn)=>Object.fromEntries(keys.map(k=>[k,fn(k)]))
export const partner=(n,mask)=>nodes[nodes.indexOf(n)^mask]
const state=x=>x==='+'?'pass':x==='-'?'fail':'unknown'
const file=name=>readFileSync(new URL(name,import.meta.url),'utf8').replaceAll('\r\n','\n')

export function load(){
  const raw=file('panel.csv')
  assert.equal(hash(raw),JSON.parse(file('pins.json')).table)
  const groups=[]
  for(const line of raw.trim().split('\n').slice(1)){
    const [rank,task,repo,F,P,n,present,applied,official,f,r,extra,conflict]=line.split(',')
    assert.match(f,/^[+?-]+$/)
    assert.match(r,/^[+?-]*$/)
    assert.equal(+F,f.length)
    assert.equal(+P,r.length)
    const k=Number(+F>1),m=Math.min(8,Math.max(0,+P-1))
    const visible=f.slice(0,k)+r.slice(0,m),hidden=f.slice(k)+r.slice(m)
    assert.ok(hidden.length>=1 && f.length-k>=1)
    assert.ok(present==='1'||(applied==='?'&&official==='?'&&/^\?+$/.test(hidden+visible)))
    const row=groups[+rank]??={task,repo,fix:k,total:+F+(+P),checks:k+m,signals:{},outcomes:{}}
    assert.ok(!row.signals[n]&&row.task===task&&row.repo===repo&&row.checks===visible.length)
    row.signals[n]=inspectCandidate(applied==='?'?null:applied==='1',[...visible].map(state))
    row.outcomes[n]={ok:applied==='1'&&/^\++$/.test(hidden),official:official==='1',
      applied:applied==='1',present:present==='1',extra:+extra,conflict:+conflict,
      missing:(hidden+visible).split('?').length-1}
  }
  assert.equal(groups.length,500)
  assert.equal(new Set(groups.map(r=>r.task)).size,500)
  assert.equal(groups.filter(r=>r.fix).length,155)
  for(const g of groups)assert.deepEqual(Object.keys(g.signals),nodes)
  return groups
}

// A policy receives only the authorized view. No test outcomes or task IDs.
export const view=({repo,signals,checks})=>({repo,signals,checks})
export function decide(row,n,j,rule='gate'){
  const access=reviewCandidate(row.signals[n],()=>row.signals[j])
  const query=rule==='blind'||access.requested
  const replace=rule==='gate'?access.replace:query
  return {use:replace?j:n,query:+query,reads:rule==='blind'?0:row.checks*(1+Number(query))}
}

export function learn(support){
  assert.equal(support.length,100)
  const table={}
  for(const n of nodes)for(const j of others(n)){
    const groups=table[n+'-'+j]={}
    for(const row of support){
      const use=decide(view(row),n,j).use
      const own=row.outcomes[n].ok,ok=row.outcomes[use].ok
      for(const k of ['all',row.repo]){
        const counts=groups[k]??={total:0,gains:0,losses:0}
        counts.total++
        counts.gains+=Number(!own&&ok)
        counts.losses+=Number(own&&!ok)
      }
    }
  }
  return table
}
const empty={total:0,gains:0,losses:0}
export function prefer(history,n,repo){
  const scores=others(n).map(j=>{
    const bucket=history[n+'-'+j]
    return [j,transferScore(bucket[repo]??empty,bucket.all,10,1.5)]
  })
  // All peers share the same denominator and the fixed node order breaks ties.
  return scores.sort((a,b)=>b[1]-a[1])[0][0]
}
export function plan(rows,history){
  return rows.map(row=>dict(nodes,n=>{
    const cross=partner(n,1),picked=prefer(history,n,row.repo)
    const fixed=prefer(history,n,null)
    const options=dict(others(n),j=>decide(row,n,j))
    // Read the same authorized reports from a centralized copy.
    const copy=row.signals[n]==='fail'&&row.signals[picked]==='pass'?picked:n
    assert.equal(copy,options[picked].use)
    return {picked,fixed,gate:options[cross],blind:decide(row,n,cross,'blind'),
      localFail:decide(row,n,cross,'localFail'),repo:options[picked],global:options[fixed],
      crossHost:options[cross],crossModel:options[partner(n,2)],both:options[partner(n,3)],
      random:Object.values(options)}
  }))
}
