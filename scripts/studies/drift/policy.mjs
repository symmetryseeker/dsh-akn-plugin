import {chooseHistoryPeer} from '../../../packages/client/src/window.ts'
import {hash} from '../science/design.mjs'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
export const names=['local','newOnly','ring','random','frozen','prefix','recent','gated','recentNewOnly']
export const pairs=[['recent','prefix'],['recent','random'],['gated','local'],['local','newOnly'],
  ['recent','recentNewOnly'],['recent','frozen'],['recent','ring'],['prefix','random'],['gated','recent']]
export const sources={bank:'5005a6494cbedfed4be5c2d0a31e2251d217b4075897af50515fe949785c74ee',
  digits:'8fc394b68668b4e9e8431e96b55b14e6e2adb9384f80f685b02b29e95cc9c503'}
export const sequence=(ds,s)=>hash('aen15/'+ds+'/'+s)
export function load(ds){
  const raw=readFileSync(new URL(ds+'.csv',import.meta.url),'utf8').replaceAll('\r\n','\n')
  assert.equal(hash(raw),sources[ds])
  const epochs=Array.from({length:16},()=>({test:[],probe:[]}))
  for(const line of raw.trim().split('\n').slice(1)){
    const [t,role,id,node,gold,...rest]=line.split(',')
    const n=+node
    const hits=[0,1,2,3].map(i=>[0,1].map(mode=>{
      const [key,w,y]=rest.slice(6*i+3*mode,6*i+3*mode+3)
      return key==='-1'?null:{key,w:+w,y:+y}
    }))
    const random=[0,1,2,3].filter(i=>i!==n)[parseInt(sequence(ds,'peer/'+id).slice(0,8),16)%3]
    epochs[+t][role].push({query:{hits,n,random},gold:+gold})
  }
  return epochs
}
export function select(n,history){
  const ring=(n+1)%4
  const recent=chooseHistoryPeer(n,4,history,2)
  const prefix=chooseHistoryPeer(n,4,history,16)
  const frozen=history.length<4?ring:chooseHistoryPeer(n,4,history.slice(0,4),4)
  const gated=chooseHistoryPeer(n,4,history,2,true)
  return [null,null,ring,null,frozen,prefix,recent,gated,recent]
}
export function replay(ds,epochs,mode,seed){
  const states=[[],[],[],[]],cache=new Map(),k=ds==='bank'?77:10
  const epochsOut=[],trace=[],snapshots=[]
  function corrupt(hit){
    if(!cache.has(hit.key)){
      const h=sequence(ds,'noise/'+seed+'/'+hit.key)
      const flip=parseInt(h.slice(0,8),16)/2**32<.6
      cache.set(hit.key,flip?(hit.y+1+parseInt(h.slice(8,16),16)%(k-1))%k:hit.y)
    }
    return cache.get(hit.key)
  }
  for(const [t,{test,probe}] of epochs.entries()){
    const start=mode==='fixed'?0:Math.floor(t/4)
    const impaired=i=>mode!=='clean'&&(i===start||i===(start+1)%4)
    function predict({hits,n},peer,window){
      const x=hits[n][window],y=peer===null?null:hits[peer][window]
      if(!y||x&&(x.w>y.w||x.w===y.w&&x.key<y.key))return x?.y??-1
      return impaired(peer)?corrupt(y):y.y
    }
    // Select before scoring, never feed a test outcome back into states.
    const selected=states.map((history,n)=>select(n,history))
    snapshots.push(selected.map(row=>[row[5],row[6],row[7]]))
    const correct=names.map(()=>0),covered=names.map(()=>0),calls=names.map(()=>0)
    const gains=pairs.map(()=>0),losses=pairs.map(()=>0)
    for(const {query,gold} of test){
      const senders=[...selected[query.n]]
      senders[3]=query.random
      const predictions=senders.map((p,i)=>predict(query,p,i===1||i===8?1:0))
      trace.push([...senders.map(x=>x??-1),...predictions])
      const ok=predictions.map((x,i)=>{
        calls[i]+=Number(senders[i]!==null)
        covered[i]+=Number(x!==-1)
        correct[i]+=Number(x===gold)
        return x===gold
      })
      pairs.forEach(([a,b],i)=>{
        const d=Number(ok[names.indexOf(a)])-Number(ok[names.indexOf(b)])
        gains[i]+=Number(d>0)
        losses[i]+=Number(d<0)
      })
    }
    epochsOut.push({n:test.length,correct,covered,calls,gains,losses})
    const feedback=states.map(()=>[0,0,0,0])
    for(const {query,gold} of probe){
      const {n}=query
      const base=Number(predict(query,null,0)===gold)
      for(let j=0;j<4;j++)if(j!==n)feedback[n][j]+=Number(predict(query,j,0)===gold)-base
    }
    for(let n=0;n<4;n++)states[n].push(feedback[n])
  }
  const total=f=>epochsOut[0][f].map((_,i)=>epochsOut.reduce((s,x)=>s+x[f][i],0))
  return {seed,decisionHash:hash(trace),feedbackHash:hash(states),snapshots,epochsOut,
    totals:Object.fromEntries(['correct','covered','calls','gains','losses'].map(f=>[f,total(f)]))}
}
