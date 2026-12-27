import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {hash} from '../science/design.mjs'
import {decide,policies,comparisons,receiver} from './network.mjs'
import {read,support,labels,ranks,tasks,scenario} from './inputs.mjs'
const fields=Object.keys(comparisons)
const dict=(keys,fn)=>Object.fromEntries(keys.map(k=>[k,fn(k)]))
const series=()=>Array(8).fill(0)
const empty=new Set()
function run(seed,count){
  const {ids,book,withdrawn}=scenario(seed,count)
  const stats=dict(policies,()=>({correct:0,covered:0,postResidual:0,exposures:0,sourceCounts:new Map()}))
  const pairs=dict(fields,()=>({gains:0,losses:0,changed:0,g:series(),l:series()}))
  for(const [j,t] of tasks.entries()){
    const phase=Math.floor(j/385)
    const answers=decide(t.paths,book,phase<4?empty:withdrawn)
    const y=labels[t.id]
    for(const k of policies){
      const {prediction,kept}=answers[k],stat=stats[k]
      stat.correct+=Number(prediction===y)
      stat.covered+=Number(prediction!==-1)
      const used=new Set()
      for(const x of kept){
        if(!x.poisoned||used.has(x.id))continue
        used.add(x.id)
        if(x.owner!==t.id%4){
          stat.exposures++
          stat.sourceCounts.set(x.id,(stat.sourceCounts.get(x.id)??0)+1)
        }
      }
      if(phase>=4&&used.size)stat.postResidual++
    }
    for(const k of fields){
      const a=answers[receiver[k]??k].prediction,b=answers[comparisons[k]].prediction
      const pair=pairs[k]
      if(a===b)continue
      pair.changed++
      if(a===y){pair.gains++;pair.g[phase]++}
      if(b===y){pair.losses++;pair.l[phase]++}
    }
  }
  assert.equal(stats.withdraw.postResidual+stats.directWithdraw.postResidual,0)
  for(const k of policies){
    const s=stats[k]
    s.downstreamPerSource=count?s.exposures/count:0
    s.maxDownstream=Math.max(0,...s.sourceCounts.values())
    delete s.sourceCounts
  }
  for(const k of fields){
    const p=pairs[k]
    p.net=p.gains-p.losses
    p.net15=p.gains-1.5*p.losses
    p.net2=p.gains-2*p.losses
    assert.equal(p.net,stats[receiver[k]??k].correct-stats[comparisons[k]].correct)
  }
  return {seed,count,idsHash:hash(ids),stats,pairs}
}
const total=xs=>xs.reduce((a,b)=>a+b,0)
function summarize(count){
  const rows=Array.from({length:40},(_,i)=>run(i,count))
  const mean=fn=>+(total(rows.map(fn))/rows.length).toFixed(6)
  const stats=dict(policies,k=>dict(Object.keys(rows[0].stats[k]),f=>mean(r=>r.stats[k][f])))
  const pairs=dict(fields,k=>{
    const metrics=['gains','losses','changed','net','net15','net2']
    const values=f=>rows.map(r=>r.pairs[k][f])
    return {...dict(metrics,f=>mean(r=>r.pairs[k][f])),
      ranges:dict(metrics,f=>[Math.min(...values(f)),Math.max(...values(f))]),
      positive:values('net').filter(n=>n>0).length,
      negative:values('net').filter(n=>n<0).length,
      byPhase:dict(['g','l'],f=>series().map((_,i)=>mean(r=>r.pairs[k][f][i])))}
  })
  return {count,stats,pairs,seeds:rows.map(r=>[r.seed,r.idsHash,...fields.flatMap(k=>[r.pairs[k].gains,r.pairs[k].losses])])}
}
const results={replayOnly:true,sources:hash(support),labels:hash(labels),ranks:hash(ranks),
  callsPerQuery:4,bytesPerQuery:768,seedColumns:['seed','idsHash',...fields.flatMap(k=>[k+'G',k+'L'])],
  scenarios:[0,39,116].map(summarize)}
if(process.argv.includes('--write'))writeFileSync(new URL('results.json',import.meta.url),JSON.stringify(results,null,2)+'\n')
assert.deepEqual(JSON.parse(read('results.json')),results)
for(const r of results.scenarios){
  console.log('Wrong labels:',r.count,Object.fromEntries(policies.map(k=>[k,r.stats[k].correct])))
  for(const k of ['relay','unique','withdraw','deduplication','feedback','matchedFeedback']){
    const {gains,losses,net,net15,positive,negative}=r.pairs[k]
    console.log(k,gains,losses,net,net15,positive,negative)
  }
}
