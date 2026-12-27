import {writeFileSync,readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {hash} from '../science/design.mjs'
import {load,view,learn,plan,nodes,dict,partner} from './design.mjs'

const rows=load()
const support=rows.slice(0,100)
const history=learn(support)
const actions=plan(rows.map(view),history)
const repos=[...new Set(rows.map(r=>r.repo))].sort()
assert.equal(repos.length,12)
const altered=structuredClone(rows)
for(const r of altered.slice(100))for(const o of Object.values(r.outcomes)){
  o.ok=!o.ok
  o.official=!o.official
}
assert.deepEqual(plan(altered.map(view),learn(altered.slice(0,100))),actions)
const round=v=>+v.toFixed(9)
const sum=xs=>xs.reduce((s,v)=>s+v,0)
const methods={25:['local','blind','localFail','permuted','gate'],
  26:['local','crossHost','crossModel','both','global','random','repo']}
const base={use:'',query:0,reads:0}
const idx=rows.map((_,i)=>i)
const recorded=(i,n,key)=>[n,partner(n,1)].every(j=>rows[i].outcomes[j][key])
function summarise(ids,n,arm){
  let gains=0,losses=0,queries=0,reads=0,switches=0,before=0,officialBefore=0,officialCorrect=0
  const rates={}
  if(arm==='permuted')for(const repo of repos){
    const ri=ids.filter(i=>rows[i].repo===repo)
    if(ri.length)rates[repo]=ri.filter(i=>actions[i][n].gate.use!==n).length/ri.length
  }
  for(const i of ids){
    const {repo,outcomes}=rows[i],a=actions[i][n],own=outcomes[n]
    before+=Number(own.ok)
    officialBefore+=Number(own.official)
    const add=({use,query,reads:cost},w)=>{
      const selected=outcomes[use]
      gains+=w*Number(!own.ok&&selected.ok)
      losses+=w*Number(own.ok&&!selected.ok)
      queries+=w*query
      reads+=w*cost
      switches+=w*Number(use!==n)
      officialCorrect+=w*Number(selected.official)
    }
    if(arm==='local')add({...base,use:n},1)
    else if(arm==='permuted'){
      add({...a.gate,use:partner(n,1)},rates[repo])
      add({...a.gate,use:n},1-rates[repo])
    }else if(arm==='random')for(const x of a.random)add(x,1/3)
    else add(a[arm],1)
  }
  const U=gains-1.5*losses
  const V=U-queries*.01-reads*.001
  const correct=before+gains-losses
  const fields={count:ids.length,before,correct,accuracy:correct/ids.length,gains,losses,switches,
    queries,reads,U,V,officialBefore,officialCorrect}
  return dict(Object.keys(fields),k=>round(fields[k]))
}
const selected=(ids,names)=>dict(nodes,n=>dict(names,k=>summarise(ids,n,k)))
const subset=(n,which)=>idx.filter(i=>which==='extra'?rows[i].fix:which==='single'?!rows[i].fix:
  which==='all'||recorded(i,n,which))
const layers=dict(['extra','single','present','applied'],k=>dict(nodes,n=>
  dict(['local','gate'],m=>summarise(subset(n,k),n,m))))
const results={},trace=[['study','rank','receiver','source','use','query','checks','global','visible','peer']]
for(const study of [25,26]){
  const ids=study===25?idx:idx.slice(100)
  const treatment=study===25?'gate':'repo',control=study===25?'local':'random'
  const stats=selected(ids,methods[study])
  for(const i of ids)for(const n of nodes){
    const a=actions[i][n],j=study===25?partner(n,1):a.picked
    const d=a[treatment]
    trace.push([study,i,n,j,d.use,d.query,d.reads,study===25?'-':a.fixed,
      rows[i].signals[n],d.query?rows[i].signals[j]:'-'])
  }
  const effects=dict(nodes,n=>round(stats[n][treatment].V-stats[n][control].V))
  const delta=round(sum(Object.values(effects)))
  const byRepo=dict(repos,repo=>{
    const ri=ids.filter(i=>rows[i].repo===repo)
    const pairs=dict(nodes,n=>{
      const a=summarise(ri,n,treatment),b=summarise(ri,n,control)
      return {gains:a.gains,losses:a.losses,V:a.V,contrast:round(a.V-b.V)}
    })
    const total=round(sum(nodes.map(n=>pairs[n].contrast)))
    return {tasks:ri.length,pairs,total,without:round(delta-total)}
  })
  const worst=round(Math.min(...Object.values(byRepo).map(x=>x.without)))
  const pass=nodes.every(n=>stats[n][treatment].V>0&&effects[n]>0)&&worst>0
  results[study]={stats,effects,delta,byRepo,worst,pass}
  console.log(study,{effects,delta,worst,pass})
  for(const n of nodes){
    const r=stats[n][treatment]
    console.log(n,r.before,r.correct,r.gains,r.losses,r.queries,r.reads,r.U,r.V,r.officialBefore,r.officialCorrect)
  }
}
const reliability=dict(nodes,n=>dict(['extra','conflict','missing','present','applied'],m=>
  sum(rows.map(r=>Number(r.outcomes[n][m])))))
const cost=.001*4*sum(support.map(r=>r.total))
const sensitivity={historyCost:round(cost),pooledAfterCost:round(sum(nodes.map(n=>results[26].stats[n].repo.V))-cost),
  extraAfterCost:round(results[26].delta-cost)}
const csv=trace.map(row=>row.join(',')).join('\n')+'\n'
const summary={results,layers,reliability,sensitivity,history,trace:hash(csv)}
for(const [file,data] of [['decisions.csv',csv],['summary.json',JSON.stringify(summary,null,2)+'\n']]){
  const url=new URL(file,import.meta.url)
  if(process.argv.includes('--write'))writeFileSync(url,data,{flag:'wx'})
  assert.equal(hash(readFileSync(url,'utf8').replaceAll('\r\n','\n')),hash(data))
}
console.log(sensitivity)
