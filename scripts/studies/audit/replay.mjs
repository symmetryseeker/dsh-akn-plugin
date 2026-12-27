import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {hash} from '../science/design.mjs'
import {nodes,load,pins,world} from './inputs.mjs'
import {arms,observe,route,compact,signature,enumerate} from './policy.mjs'

const delays=[1,3,'jitter']
const dict=(keys,fn)=>Object.fromEntries(keys.map(k=>[k,fn(k)]))
const mean=xs=>Number((xs.reduce((x,y)=>x+y,0)/xs.length).toFixed(6))
const fresh=()=>({correct:0,noMatch:0,gains:0,losses:0,remote:0})
const metrics=Object.keys(fresh())
function grade(env){
  return env.map(group=>group.map(({targets},n)=>{
    const table=dict([-1,...nodes,4],fresh)
    for(const {predictions:p,gold,random} of targets){
      const own=p[n]===gold
      for(let j=-1;j<=4;j++){
        const row=table[j],y=p[j===-1?random:j],ok=y===gold
        row.correct+=Number(ok)
        row.noMatch+=Number(y===null)
        row.gains+=Number(ok&&!own)
        row.losses+=Number(!ok&&own)
        row.remote+=Number(j!==4&&j!==n)
      }
    }
    return table
  }))
}
function aggregate(table,actions,size){
  const stats=dict(arms,fresh)
  for(const [t,group] of actions.entries())for(const n of nodes)for(const a of arms){
    const row=table[t][n][group[n][a]]
    for(const metric of metrics)stats[a][metric]+=row[metric]
  }
  for(const [i,a] of arms.entries()){
    const s=stats[a]
    assert.equal(s.correct,stats.local.correct+s.gains-s.losses)
    s.probes=i<3?0:1536
    s.accuracy=s.correct/size
    s.U=s.gains-1.5*s.losses
    s.net01=s.U-.01*(s.remote+s.probes)
  }
  return stats
}
const tests=['ipw-biased','ipw-mix','mix-biased','ipw-uniform','ipw-bounded',
  'ttl-ipw','arrival-ipw','adaptive-ipw','adaptive-local','adaptive-ttl',
  'adaptive-random','adaptive-pooled','ipw-pooled','uniform-pooled','ttl-pooled','bounded-pooled']
function summarize(rows){
  assert.equal(rows.length,40)
  const stats=dict(arms,k=>dict(Object.keys(rows[0][k]),m=>mean(rows.map(r=>r[k][m]))))
  const contrasts=dict(tests,k=>{
    const [a,b]=k.split('-')
    const diff=rows.map(r=>r[a].U-r[b].U)
    return {delta:mean(diff),wins:diff.filter(v=>v>0).length,ties:diff.filter(v=>v===0).length,
      min:Math.min(...diff),max:Math.max(...diff),net01:mean(rows.map(r=>r[a].net01-r[b].net01))}
  })
  return {stats,contrasts}
}
function checkTime(env,actions){
  const changed=structuredClone(env)
  for(const block of changed)for(const group of block)for(const row of group.targets)row.gold=-1
  assert.deepEqual(route(observe(changed),'jitter'),actions)
  // Completely replace feedback for epoch 8 onward, preserving earlier arrivals.
  const masked=observe(changed)
  for(const block of masked.slice(8))for(const group of block)
    for(const row of Object.values(group.scores))row.fill(-100)
  assert.deepEqual(route(masked,'jitter').slice(0,9),actions.slice(0,9))
}
const grid={},lines=[['dataset','mode','seed','delay','decisions','feedback',...arms]]
for(const ds of Object.keys(pins)){
  const panel=load(ds)
  const size=ds==='bank'?2048:4000
  for(const mode of ['clean','fixed','rotate']){
    const rows=dict(delays,()=>[])
    for(let seed=0;seed<40;seed++){
      const env=world(ds,panel,mode,seed)
      const records=observe(env),feedback=hash(signature(records))
      const decisions=dict(delays,d=>route(records,d))
      if(!seed)checkTime(env,decisions.jitter)
      enumerate(env)
      // No target scores exist until the full action trace is locked.
      const table=grade(env)
      for(const d of delays){
        const stats=aggregate(table,decisions[d],size)
        rows[d].push(stats)
        lines.push([ds,mode,seed,d,hash(compact(decisions[d])),feedback,...arms.map(a=>stats[a].U)])
      }
    }
    for(const d of delays)grid[[ds,mode,d].join('/')]=summarize(rows[d])
  }
}
const gates={}
for(const [id,test,delay] of [[18,'ipw-biased',1],[19,'ttl-ipw','jitter'],
  [20,'adaptive-ipw','jitter'],[21,'adaptive-local','jitter']]){
  const details=dict(Object.keys(pins),ds=>{
    const {stats,contrasts}=grid[[ds,'rotate',delay].join('/')]
    const {delta,wins}=contrasts[test],U=stats[test.split('-')[0]].U
    return {delta,wins,U,pass:U>0&&delta>0&&wins>=32}
  })
  gates[id]={test,delay,details,pass:Object.values(details).every(r=>r.pass)}
  console.log(id,JSON.stringify(gates[id]))
}
const csv=lines.map(row=>row.join(',')).join('\n')+'\n'
function verify(name,content){
  const file=new URL(name,import.meta.url)
  if(process.argv.includes('--write'))writeFileSync(file,content,{flag:'wx'})
  assert.equal(hash(readFileSync(file,'utf8').replaceAll('\r\n','\n')),hash(content),name)
  console.log(name,hash(content))
}
verify('traces.csv',csv)
verify('summary.json',JSON.stringify({pins,traces:hash(csv),gates,grid},null,2)+'\n')
