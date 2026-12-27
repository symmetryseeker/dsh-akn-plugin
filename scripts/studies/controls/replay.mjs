import {pins,scenarios,arms,load,environment,select,score,dict} from './design.mjs'
import {hash} from '../science/design.mjs'
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const round=x=>+x.toFixed(8)
const mean=xs=>round(xs.reduce((a,b)=>a+b,0)/xs.length)
const comparisons=['bounded-local','bounded-matched','bounded-full3','bounded-local3',
  'bounded-volume','matched-volume','bounded-full','bounded-screened3','bounded-copy']
const traces=[['ds','mode','seed','actions',...arms]]
const grid={}
for(const ds of Object.keys(pins)){
  const panel=load(ds)
  for(const mode of Object.keys(scenarios)){
    const batch=[]
    for(let seed=0;seed<40;seed++){
      const env=environment(ds,panel,mode,seed)
      const feedback=env.map(g=>g.map(r=>r.feedback))
      const actions=select(feedback)
      if(seed===0)assert.deepEqual(actions.slice(0,8),select(feedback.slice(0,8)))
      const stats=score(panel,env,actions)
      traces.push([ds,mode,seed,hash(actions),...arms.map(a=>round(stats[a].V))])
      batch.push(stats)
    }
    const stats=dict(arms,k=>dict(Object.keys(batch[0][k]),field=>mean(batch.map(s=>s[k][field]))))
    const comparisonsByPair=dict(comparisons,k=>{
      const [a,b]=k.split('-')
      const diff=metric=>batch.map(r=>r[a][metric]-r[b][metric])
      const v=diff('V')
      return {delta:mean(v),wins:v.filter(x=>x>1e-9).length,ties:v.filter(x=>Math.abs(x)<1e-9).length,
        zeroPrice:mean(diff('U')),freeCopy:mean(diff('freeCopy')),min:round(Math.min(...v)),max:round(Math.max(...v))}
    })
    grid[ds+'/'+mode]={stats,comparisons:comparisonsByPair}
    console.log(ds,mode,'V',...arms.map(k=>stats[k].V.toFixed(2)))
  }
}
const gates={}
for(const [i,k] of comparisons.slice(0,3).entries()){
  const details=dict(Object.keys(pins),ds=>{
    const row=grid[ds+'/rotate60'],V=row.stats.bounded.V
    const {delta,wins}=row.comparisons[k]
    return {V,delta,wins,pass:V>0&&delta>0&&wins>=32}
  })
  gates[22+i]={k,details,pass:Object.values(details).every(r=>r.pass)}
}
console.log(JSON.stringify(gates))
const data=traces.map(r=>r.join(',')).join('\n')+'\n'
for(const [name,raw] of [['traces.csv',data],['summary.json',JSON.stringify({pins,traces:hash(data),gates,grid},null,2)+'\n']]){
  const url=new URL(name,import.meta.url)
  if(process.argv.includes('--write'))writeFileSync(url,raw,{flag:'wx'})
  assert.equal(hash(readFileSync(url,'utf8').replaceAll('\r\n','\n')),hash(raw))
}
