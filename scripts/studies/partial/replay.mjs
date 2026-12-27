import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {inputs,environment,choose,mask,names,settings,modes,windowPrice} from './design.mjs'
import {hash} from '../science/design.mjs'
import {replay} from '../drift/policy.mjs'

const {tasks,past}=inputs()
const nodes=[0,1,2,3]
const mean=xs=>xs.reduce((a,x)=>a+x,0)/xs.length
const dict=(keys,f)=>Object.fromEntries(keys.map((k,i)=>[k,f(k,i)]))
const round=x=>Number(x.toFixed(6))
function simulate(world,setting,d,reference){
  const visible=world.map(group=>group.map(({examples},n)=>mask(examples,n,setting)))
  const decisions=world.map((_,t)=>nodes.map(n=>choose(n,visible,t,d)))
  const edges=decisions.map(group=>group.map(x=>x.edges))
  const stats=names.map(()=>({chosen:0,probeNonpositive:0,testNonpositive:0,
    correct:0,noMatch:0,remote:0,gains:0,losses:0}))
  const timeline=world.map(()=>names.map(()=>0))
  // Only after locking all choices, audit the full probe score and grade held-out targets.
  for(const [t,block] of world.entries())for(const n of nodes){
    const {scores,edges:peers}=decisions[t][n]
    if(setting==='full'){
      assert.equal(peers[2],peers[4])
      assert.equal(peers[2],peers[3])
      if(d===1)assert.equal(peers[1],reference[t][n][2])
    }
    if(t<d)assert.ok(peers.every(p=>p===null))
    const full=nodes.map(j=>{
      let utility=0
      for(let u=Math.max(0,t-d-1);u<=t-d;u++)for(const {gold,prediction:y} of world[u][n].examples){
        if(y[n]===gold&&y[j]!==gold)utility-=windowPrice
        if(y[n]!==gold&&y[j]===gold)utility++
      }
      const {lower,upper}=scores[j]
      assert.ok(lower<=utility&&utility<=upper)
      return utility
    })
    peers.forEach((peer,i)=>{
      const s=stats[i]
      let unit=0
      if(peer!==null){
        s.chosen++
        s.probeNonpositive+=Number(full[peer]<=0)
        if(i>=3)assert.ok(full[peer]>0)
      }
      for(const {gold,prediction:y} of block[n].targets){
        const own=y[n]===gold,answer=y[peer??n],hit=answer===gold
        s.correct+=Number(hit)
        s.noMatch+=Number(answer===null)
        s.remote+=Number(peer!==null)
        s.gains+=Number(hit&&!own)
        s.losses+=Number(!hit&&own)
        unit+=hit&&!own?1:!hit&&own?-windowPrice:0
      }
      if(peer!==null&&unit<=0)s.testNonpositive++
      timeline[t][i]+=unit
    })
  }
  for(const [i,s] of stats.entries()){
    s.utility=s.gains-windowPrice*s.losses
    s.net=s.gains-s.losses
    assert.equal(s.correct-stats[0].correct,s.net)
    assert.equal(s.remote,s.chosen*48)
    assert.equal(timeline.reduce((v,row)=>v+row[i],0),s.utility)
    s.accuracy=100*s.correct/3072
    s.remoteWithProbes=i===0?0:s.remote+1536
  }
  return {stats,timeline,decisionHash:hash(edges)}
}
function aggregate(rows){
  const avg=f=>round(mean(rows.map(f)))
  const arms=dict(names,(_,i)=>dict(Object.keys(rows[0].stats[i]),field=>avg(r=>r.stats[i][field])))
  const differences=rows.map(r=>r.stats[4].utility-r.stats[2].utility)
  const primary={mean:round(mean(differences)),min:Math.min(...differences),max:Math.max(...differences),
    positive:differences.filter(x=>x>0).length,negative:differences.filter(x=>x<0).length}
  const utilityByEpoch=rows[0].timeline.map((_,t)=>names.map((a,i)=>avg(r=>r.timeline[t][i])))
  const seedTable=rows.map(({decisionHash,stats},seed)=>[seed,decisionHash,...stats.map(s=>s.utility)])
  return {arms,primary,utilityByEpoch,seedTable}
}

const report={offlineOnly:true,heldout:3072,probeCalls:1536,weight:windowPrice,names,grid:{}}
for(const mode of modes){
  const sums={}
  for(let seed=0;seed<(mode==='clean'?1:40);seed++){
    const world=environment(tasks,mode,seed)
    const reference=replay('bank',past,mode,seed).snapshots
    for(const setting of settings)for(const d of [1,3]){
      const key=[mode,setting,d].join('/')
      const panel=simulate(world,setting,d,reference)
      ;(sums[key]??=[]).push(panel)
      if(seed===0){
        const swapped=world.map(group=>group.map(row=>({...row,targets:row.targets.map(q=>({...q,gold:-99}))})))
        assert.equal(panel.decisionHash,simulate(swapped,setting,d,reference).decisionHash)
      }
    }
  }
  for(const [key,rows] of Object.entries(sums)){
    const cell=report.grid[key]=aggregate(rows)
    console.log(key,cell.arms.weighted.utility,cell.arms.bounded.utility,cell.primary.mean,cell.primary.positive)
  }
}
const main=report.grid['rotate/positiveHalf/1']
report.advance=main.primary.mean>0&&main.primary.positive>=32&&main.arms.bounded.utility>0
const raw=JSON.stringify(report,null,2)+'\n'
const path=new URL('results.json',import.meta.url)
if(process.argv.includes('--write'))writeFileSync(path,raw,{flag:'wx'})
assert.equal(hash(raw),hash(readFileSync(path,'utf8').replaceAll('\r\n','\n')))
console.log('Prespecified advance gate:',report.advance)
