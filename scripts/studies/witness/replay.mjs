import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {hash} from '../science/design.mjs'
import {recommend,decide,cutoff,schedules,scopes} from './policy.mjs'

const read=file=>readFileSync(new URL(file,import.meta.url),'utf8').replaceAll('\r\n','\n')
const inputs=read('inputs.json')
assert.equal(hash(inputs),JSON.parse(read('pins.json')).inputs)
const {panel,base}=JSON.parse(inputs)
const raw=read('../receiver/panel.csv')
assert.equal(hash(raw),'8a0759282460c49766cd149ccdd00aea7bce3b0739d6ec7987ff8a85705ddce2')
const nodes=['MQ','OQ','MC','OC']
const dict=(keys,f)=>Object.fromEntries(keys.map((k,i)=>[k,f(k,i)]))
const repos=[...new Set(panel.slice(100).map(row=>row.repo))].sort()
const round=x=>+x.toFixed(9)
const sum=xs=>xs.reduce((a,b)=>a+b,0)
const truth=new Map()
for(const line of raw.trim().split('\n').slice(1)){
  const [,task,repo,,,node,,,official]=line.split(',')
  truth.set(task+node,{repo,ok:official==='1'})
}
assert.ok(truth.size===2000&&panel.length===500&&new Set(panel.map(r=>r.task)).size===500)
const labels=panel.map((r,t)=>{
  for(const [j,c] of r.edges){
    assert.ok(j<t&&panel[j].repo===r.repo&&c>=2&&c<=Math.min(panel[j].size,r.size))
  }
  return nodes.map(n=>{
    const result=truth.get(r.task+n)
    assert.equal(result.repo,r.repo)
    return result.ok
  })
})
const files=new Map(base.map(([t,k,v])=>[t+'/'+k,v]))
const touched=new Set()
function decisions(mode,outcomes,stop=500){
  const history=[],events=[]
  for(let t=100;t<stop;t++){
    // Only append delivered successes. The current targets and missing outcomes are inaccessible.
    while(history.length<=cutoff(t,mode)){
      const j=history.length,old=panel[j]
      history.push({size:old.size,accepted:old.edits.map((ids,n)=>outcomes[j][n]?ids:[])})
    }
    const {edges,size,edits}=panel[t]
    const picks=recommend({edges,size},history)
    const exists=k=>{
      const id=t+'/'+k
      assert.ok(files.has(id))
      touched.add(id)
      return files.get(id)
    }
    const rows=nodes.map((_,n)=>dict(scopes,s=>{
      const source=s==='private'?picks.private[n]:picks.shared
      const d=decide(source,exists,edits[n],()=>edits[n^1])
      // Same content on a synchronized copy, no alternative evidence.
      const central=d.base===1&&edits[n].length>0&&!edits[n].includes(d.file)&&edits[n^1].includes(d.file)
      assert.equal(Boolean(d.swap),central)
      assert.ok(d.from<=cutoff(t,mode))
      return d
    }))
    events.push({t,repo:panel[t].repo,rows})
  }
  return events
}
function stats(events,n,arm){
  const m={tasks:events.length,before:0,proposed:0,confirmed:0,queries:0,checks:0,swaps:0,gains:0,losses:0}
  const rates={}
  if(arm==='matched')for(const repo of repos){
    const part=events.filter(e=>e.repo===repo)
    if(part.length)rates[repo]=sum(part.map(e=>e.rows[n].shared.swap))/part.length
  }
  for(const {t,rows,repo} of events){
    const local=labels[t][n],peer=labels[t][n^1]
    const d=arm==='blind'||arm==='local'?{from:-1,base:-1,checks:0,query:+(arm==='blind'),swap:+(arm==='blind')}
      :rows[n][arm==='matched'?'shared':arm]
    const weight=arm==='matched'?rates[repo]:d.swap
    m.before+=+local
    m.proposed+=Number(d.from>=0)
    m.confirmed+=Number(d.base===1)
    m.queries+=d.query
    m.checks+=d.checks
    m.swaps+=weight
    m.gains+=weight*Number(!local&&peer)
    m.losses+=weight*Number(local&&!peer)
  }
  const correct=m.before+m.gains-m.losses
  const U=m.gains-1.5*m.losses
  const V=U-.01*m.queries-.001*m.checks
  const result={...m,correct,accuracy:correct/m.tasks,U,V}
  return dict(Object.keys(result),k=>round(result[k]))
}
function contrast(events,n){
  const a=stats(events,n,'shared'),b=stats(events,n,'private')
  const active=events.map(e=>e.rows[n])
  const count=f=>active.filter(x=>f(x.shared,x.private)).length
  return {V:round(a.V-b.V),U:round(a.U-b.U),otherFile:count((x,y)=>x.file!==y.file),
    differentQuery:count((x,y)=>x.query!==y.query),
    sharedOnly:count((x,y)=>x.swap&&!y.swap),privateOnly:count((x,y)=>y.swap&&!x.swap)}
}

const lines=[['schedule','time','node','memory','source','file','atBase','query','swap','checks']]
const results=dict(schedules,mode=>{
  const events=decisions(mode,labels)
  const changed=labels.map((r,t)=>t>=300?r.map(v=>!v):r)
  // A crash on an attempt to access future outcomes is preferable to silent leakage.
  const last=mode==='frozen'?500:mode==='next'?301:321
  assert.deepEqual(decisions(mode,changed,last),events.slice(0,last-100))
  for(const {t,rows} of events)for(const [n,r] of rows.entries())for(const s of scopes){
    const d=r[s]
    lines.push([mode,t,nodes[n],s,d.from,d.file,d.base,d.query,d.swap,d.checks])
  }
  const byNode=dict(nodes,(_,n)=>dict(['local','blind','private','shared','matched'],k=>stats(events,n,k)))
  const effects=dict(nodes,(_,n)=>contrast(events,n))
  const total=round(sum(nodes.map(n=>effects[n].V)))
  const groups=dict(repos,repo=>{
    const part=events.filter(e=>e.repo===repo)
    const V=round(sum(nodes.map((_,n)=>contrast(part,n).V)))
    return {tasks:part.length,V,without:round(total-V)}
  })
  const worst=Math.min(...Object.values(groups).map(g=>g.without))
  const pass=worst>0&&nodes.every(n=>byNode[n].shared.V>0&&effects[n].V>0)
  console.log(mode,total,worst,pass)
  for(const n of nodes){
    const s=byNode[n].shared
    console.log(n,'shared G,L,V',s.gains,s.losses,s.V,'private V',byNode[n].private.V,'delta',effects[n].V)
  }
  return {byNode,effects,total,groups,worst,pass}
})
assert.equal(touched.size,files.size)
const csv=lines.map(r=>r.join(',')).join('\n')+'\n'
for(const [file,data] of [['decisions.csv',csv],
    ['summary.json',JSON.stringify({trace:hash(csv),results},null,2)+'\n']]){
  const url=new URL(file,import.meta.url)
  if(process.argv.includes('--write'))writeFileSync(url,data,{flag:'wx'})
  assert.equal(hash(read(file)),hash(data))
}
