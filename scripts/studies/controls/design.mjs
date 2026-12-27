import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {hash} from '../science/design.mjs'
import {deliveredPeriods} from '../../../packages/client/src/audit.ts'
import {probeUtilityBounds} from '../../../packages/client/src/window.ts'

export const pins={sat:'e5d9414d1a9ea8e11dd0446575c623aa8dac8565af0f3348ee378060d7ef398d',
  pen:'bd37b19610fab909abeb8a45d0848d3a6ff8f3a91ae3cc939d27a35901dee374'}
export const scenarios={rotate60:.6,rotate00:0,rotate10:.1,rotate30:.3,fixed60:.6}
export const nodes=[0,1,2,3]
export const arms=['local','local3','bounded','matched','volume','full','full3','screened3','copy']
export const dict=(keys,f)=>Object.fromEntries(keys.map(k=>[k,f(k)]))
const byRank=(a,b)=>a.d-b.d||a.id-b.id
const sum=values=>values.reduce((a,x)=>a+x,0)

export function load(ds){
  const raw=readFileSync(new URL(ds+'.csv',import.meta.url),'utf8').replaceAll('\r\n','\n')
  assert.equal(hash(raw),pins[ds])
  const book=new Map(),seen=new Set()
  const groups=Array.from({length:16},()=>nodes.map(()=>({probe:[],test:[]})))
  for(const line of raw.trim().split('\n').slice(1)){
    const [epoch,kind,self,key,gold,...cells]=line.split(',')
    assert.ok(!seen.has(kind+key)&&cells.length===36)
    seen.add(kind+key)
    const hits=Array.from({length:12},(_,i)=>{
      const [id,d,y]=cells.slice(3*i,3*i+3).map(Number)
      const node=Math.floor(i/3)
      if(!book.has(id))book.set(id,{node,y})
      assert.ok(book.get(id).node===node&&book.get(id).y===y)
      return {id,d,y,node}
    }).sort(byRank)
    const local=hits.filter(h=>h.node===+self)
    const pair=nodes.map(j=>[local[0],hits.find(h=>h.node===j)].sort(byRank)[0])
    groups[+epoch][+self][kind].push({gold:+gold,hits,local,pair})
  }
  for(const id of book.keys())assert.ok(!seen.has('probe'+id))
  const count=ds==='sat'?2000:3498
  assert.equal(seen.size,count+512)
  for(const g of groups)for(const r of g)assert.equal(r.probe.length,8)
  return {groups,book,count}
}

export function environment(ds,panel,scenario,seed){
  const prefix='aen22/'+ds+'/',classes=ds==='pen'?10:6
  const draw=path=>parseInt(hash(prefix+path).slice(0,8),16)
  const wrong=new Map()
  for(const [id,{y}] of panel.book){
    const h=hash(prefix+'noise/'+seed+'/'+id)
    if(parseInt(h.slice(0,8),16)<scenarios[scenario]*2**32)
      wrong.set(id,(y+1+parseInt(h.slice(8,16),16)%(classes-1))%classes)
  }
  return panel.groups.map((g,t)=>g.map(({test,probe},n)=>{
    const start=scenario==='fixed60'?0:Math.floor(t/4)
    const damaged=nodes.map(j=>j!==n&&(j===start||j===(start+1)%4))
    const label=h=>damaged[h.node]?wrong.get(h.id)??h.y:h.y
    const tail=[seed,t,n].join('/')
    const ranked=probe.map(({pair,gold},i)=>{
      const out=pair.map(label)
      const bias=sum(out.map(y=>Number(y===gold)))-4*Number(out[n]===gold)
      return {out,gold,bias,tie:draw('tie/'+tail+'/'+i)}
    }).sort((a,b)=>b.bias-a.bias||a.tie-b.tie)
    const visible=ranked.map(({out,gold},i)=>({out,y:i<4?gold:null}))
    const arrival=t+(draw('lag/'+tail)<2**31?1:3)
    return {test,label,feedback:{arrival,visible}}
  }))
}

export function select(feedback){
  const scores=feedback.map(g=>g.map(({visible},n)=>nodes.map(j=>
    probeUtilityBounds(visible.map(({out,y})=>({own:out[n],assisted:out[j],label:y})),1.5).lower)))
  return feedback.map((_,t)=>nodes.map(n=>{
    const eligible=deliveredPeriods(feedback.slice(0,t).map(g=>g[n].arrival),t,'recent')
    const totals=nodes.map(j=>sum(eligible.map(e=>scores[e][n][j])))
    const peers=nodes.filter(j=>totals[j]>0).sort((a,b)=>totals[b]-totals[a]||a-b)
    return [peers[0]??n,...[n,...peers].sort((a,b)=>a-b)]
  }))
}

const tally=()=>({correct:0,gains:0,losses:0,remote:0})
function add(row,own,ok){
  row.correct+=Number(ok)
  row.gains+=Number(ok&&!own)
  row.losses+=Number(!ok&&own)
}
export function score(panel,env,actions){
  const results=dict(arms,tally)
  const any=tally()
  for(const [t,group] of env.entries())for(const n of nodes){
    const {test,label}=group[n]
    const [peer,...screened]=actions[t][n]
    const vote=hits=>{
      const a=label(hits[0]),b=label(hits[1]),c=label(hits[2])
      return b===c?b:a
    }
    for(const {gold,hits,local,pair} of test){
      const own=local[0].y===gold
      const merged=hits.find(h=>h.node===n||h.node===peer)
      assert.equal(merged.id,pair[peer].id)
      add(results.local,own,own)
      add(results.local3,own,vote(local)===gold)
      add(results.bounded,own,label(pair[peer])===gold)
      add(results.copy,own,label(merged)===gold)
      add(results.full,own,label(hits[0])===gold)
      add(results.full3,own,vote(hits)===gold)
      add(results.screened3,own,vote(hits.filter(h=>screened.includes(h.node)))===gold)
      for(const j of nodes)if(j!==n){
        const ok=label(pair[j])===gold
        add(any,own,ok)
        add(results.matched,own,peer===n?own:ok)
      }
      results.bounded.remote+=Number(peer!==n)
    }
  }
  // Uniform in time and peer. Compute expected flips at exactly this volume.
  const r=results.bounded.remote
  for(const metric of ['correct','gains','losses'])results.matched[metric]/=3
  results.matched.remote=results.volume.remote=r
  for(const metric of ['gains','losses'])results.volume[metric]=any[metric]*r/(3*panel.count)
  results.volume.correct=results.local.correct+results.volume.gains-results.volume.losses
  for(const a of arms){
    const s=results[a]
    assert.ok(Math.abs(s.correct-(results.local.correct+s.gains-s.losses))<1e-8)
    s.probes=['bounded','matched','volume','screened3','copy'].includes(a)?1536:0
    s.accuracy=s.correct/panel.count
    s.U=s.gains-1.5*s.losses
    s.V=s.U-.01*(s.remote+s.probes)
    s.freeCopy=['copy','screened3'].includes(a)?s.U:s.V
  }
  assert.equal(results.copy.U,results.bounded.U)
  return results
}
