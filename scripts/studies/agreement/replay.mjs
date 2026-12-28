import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {nodes,arms28,arms29,schedules,evidenceOnly,transfer} from './policy.mjs'

const hash=s=>createHash('sha256').update(s).digest('hex')
function input(name,pin){
  const data=readFileSync(new URL(name+'.json',import.meta.url),'utf8').replaceAll('\r\n','\n')
  assert.equal(hash(data),pin)
  return JSON.parse(data).rows
}
const rows=input('panel','43d1b3c230e13981729b7a3ac4b8ae01df53c55738e7ebf9805e0fe29af43e75')
const prior=input('diagnostic','9d3c3266519332428dfbe893f705e32931ca91330eeccfe162f9af930ec0400b')
assert.equal(rows.length,207)
assert.equal(new Set(rows.map(r=>r[0])).size,207)
assert.equal(prior.length,85)
assert.ok(prior.every(x=>!rows.some(r=>r[0]===x[0])))
const states=rows.map(r=>r[2]),labels=rows.map(r=>r[3])
const dict=(keys,fn)=>Object.fromEntries(keys.map((k,i)=>[k,fn(k,i)]))
const sum=arr=>arr.reduce((s,x)=>s+x,0)
const round=x=>+x.toFixed(9)
const decisions=evidenceOnly(states)
const histories=dict(schedules,key=>transfer(decisions,labels,key))
for(const key of schedules){
  // Earlier decisions remain identical even if NO future labels have been computed.
  const t=119,cut=key==='next'?t:key==='lag21'?t-20:50
  const flipped=labels.map((a,i)=>i>=cut?a.map(x=>1-x):a)
  assert.deepEqual(transfer(decisions,flipped,key).slice(0,t+1),histories[key].slice(0,t+1))
  assert.deepEqual(transfer(decisions.slice(0,t+1),labels.slice(0,cut),key),histories[key].slice(0,t+1))
}

const entries=[['index','receiver','ready','own','peer','files','functions','regions','edits','oneReviewer',
  ...schedules.flatMap(k=>['personal','borrowed','private','shared'].map(x=>k+'_'+x))]]
for(const [t,group] of decisions.entries())for(const [n,x] of group.entries()){
  entries.push([t,nodes[n],+x.ready,x.own,x.other,x.files,x.functions,x.regions,x.edits,x.oneReviewer,
    ...schedules.flatMap(k=>{
      if(t<50)return ['','','','']
      const d=histories[k][t][n]
      return [d.personal,d.borrowed,d.private,d.shared]
    })])
}
const trace=entries.map(r=>r.join(',')).join('\n')+'\n'
function experiment(mode){
  const past=mode!=='same'
  const ids=rows.map((_,i)=>i).slice(past?50:0)
  const arms=past?arms29:arms28
  const treated=past?'shared':'edits',control=past?'private':'files'
  const repos=[...new Set(ids.map(i=>rows[i][1]))].sort()
  const byRepo=dict(repos,k=>ids.filter(i=>rows[i][1]===k))
  const rates=dict(repos,k=>nodes.map((_,n)=>sum(byRepo[k].map(t=>decisions[t][n].switch))/byRepo[k].length))
  function choice(n,t,key){
    if(key==='local')return 0
    if(key==='blind')return 1
    if(key==='matched')return rates[rows[t][1]][n]
    return past?histories[mode][t][n][key]:decisions[t][n][key]
  }
  function score(n,ts,key){
    const count=ts.length
    let before=0,switches=0,gains=0,losses=0
    for(const t of ts){
      const v=choice(n,t,key)
      assert.ok(v>=0&&v<=1)
      before+=labels[t][n]
      const diff=labels[t][n^1]-labels[t][n]
      if(diff>0)gains+=v
      if(diff<0)losses+=v
      switches+=v
    }
    const correct=before+gains-losses
    const checks=['local','blind'].includes(key)?0:4*count
    const queries=key==='local'?0:key==='blind'?count:3*count
    const U=gains-1.5*losses
    const V=U-.01*queries-.001*checks
    const result={count,before,switches,gains,losses,correct,accuracy:correct/count,queries,checks,U,V}
    return dict(Object.keys(result),k=>round(result[k]))
  }
  const byNode=dict(nodes,(_,n)=>dict(arms,k=>score(n,ids,k)))
  function difference(n,ts){
    return round(score(n,ts,treated).V-score(n,ts,control).V)
  }
  function change(n,from,to){
    return ids.filter(t=>choice(n,t,control)===from&&choice(n,t,treated)===to).length
  }
  const effects=dict(nodes,(_,n)=>({V:difference(n,ids),added:change(n,0,1),dropped:change(n,1,0)}))
  const delta=round(sum(nodes.map(n=>effects[n].V)))
  const groups=dict(repos,k=>{
    const ts=byRepo[k],V=round(sum(nodes.map((_,n)=>difference(n,ts))))
    return {size:ts.length,V,without:round(delta-V)}
  })
  const worst=Math.min(...Object.values(groups).map(g=>g.without))
  const pass=worst>0&&nodes.every(n=>effects[n].V>0&&byNode[n][treated].V>0)
  const ready=ids.filter(t=>decisions[t][0].ready).length
  const pooled=dict(arms,key=>{
    const total=k=>round(sum(nodes.map(n=>byNode[n][key][k])))
    const result=dict(['before','correct','gains','losses','switches','U','V','queries','checks'],total)
    result.perDecision=round(result.U/(ids.length*4))
    return result
  })
  console.log(mode,ready,delta,worst,pass,JSON.stringify(effects))
  for(const k of arms){
    const a=pooled[k]
    console.log(k,a.switches,a.gains,a.losses,a.U,a.V)
  }
  return {treated,control,byNode,pooled,ready,effects,delta,groups,worst,pass}
}
const historical=['files','functions','regions','edits'].map((level,i)=>{
  const known=prior.filter(r=>r[2][0][i]&&r[2][1][i])
  return {level,known:known.length,different:known.filter(r=>r[2][0][i]!==r[2][1][i]).length}
})
const results=dict(['same',...schedules],experiment)
const report={historical,trace:hash(trace),results}
for(const [name,content] of [['decisions.csv',trace],['summary.json',JSON.stringify(report,null,2)+'\n']]){
  const path=new URL(name,import.meta.url)
  if(process.argv.includes('--write'))writeFileSync(path,content,{flag:'wx'})
  assert.equal(hash(readFileSync(path,'utf8').replaceAll('\r\n','\n')),hash(content))
}
