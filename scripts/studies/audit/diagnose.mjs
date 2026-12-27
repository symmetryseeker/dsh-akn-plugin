// Post-hoc decomposition. Never consumed by any selector or primary test.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {nodes,pins,load,world} from './inputs.mjs'
import {observe,route} from './policy.mjs'
const path=name=>new URL(name,import.meta.url)
const {grid}=JSON.parse(readFileSync(path('summary.json'),'utf8'))
const pairs=['adaptive-ipw','ttl-ipw','bounded-ipw','ipw-mix','mix-biased']
const results={}
for(const ds of Object.keys(pins)){
  const panel=load(ds)
  for(const delay of [1,'jitter']){
    const key=[ds,'rotate',delay].join('/')
    const {stats}=grid[key]
    const rows={}
    for(const pair of pairs){
      rows[pair]={}
      for(const reason of ['same','dropped','added','changed'])
        rows[pair][reason]={nodePeriods:0,delta:0}
    }
    for(let seed=0;seed<40;seed++){
      const env=world(ds,panel,'rotate',seed)
      const actions=route(observe(env),delay)
      for(const [t,group] of actions.entries())for(const n of nodes){
        const value=nodes.map(j=>env[t][n].targets.reduce((s,{predictions:p,gold:y})=>{
          if((p[j]===y)===(p[n]===y))return s
          return s+(p[j]===y?1:-1.5)
        },0))
        for(const pair of pairs){
          const [a,b]=pair.split('-').map(arm=>group[n][arm])
          const reason=a===b?'same':a===n?'dropped':b===n?'added':'changed'
          rows[pair][reason].nodePeriods++
          rows[pair][reason].delta+=value[a]-value[b]
        }
      }
    }
    for(const pair of pairs){
      const [a,b]=pair.split('-')
      const effects=Object.values(rows[pair])
      assert.equal(effects.reduce((s,e)=>s+e.nodePeriods,0),40*64)
      assert.ok(Math.abs(effects.reduce((s,e)=>s+e.delta,0)/40-(stats[a].U-stats[b].U))<1e-8)
      for(const e of effects){e.delta/=40;e.nodePeriods/=40}
    }
    results[key]=rows
    console.log(key,...['adaptive-ipw','bounded-ipw'].map(k=>[k,...Object.values(rows[k]).map(e=>e.delta)]))
  }
}
const file=path('decomposition.json')
const out=JSON.stringify(results,null,2)+'\n'
if(process.argv.includes('--write'))writeFileSync(file,out,{flag:'wx'})
assert.equal(readFileSync(file,'utf8').replaceAll('\r\n','\n'),out)
