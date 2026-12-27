import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {hash} from '../science/design.mjs'
export const nodes=[0,1,2,3]
export const pins={bank:'0c0c79978aa5442959704bc7ef63893fc0c478d359777a73b4a485d805be7c71',
  letter:'fdba7ef42375c4e9435b951a4367a2c51dee3f16fbede2a7c010a58675ec4efb'}
export const draw=(ds,s)=>parseInt(hash('aen18/'+ds+'/'+s).slice(0,8),16)
const best=hits=>hits.filter(Boolean).sort((a,b)=>b.w-a.w||(a.key<b.key?-1:a.key>b.key?1:0))[0]
export function load(ds){
  const raw=readFileSync(new URL(ds+'.csv',import.meta.url),'utf8').replaceAll('\r\n','\n')
  assert.equal(hash(raw),pins[ds])
  const ids=new Set(),book=new Map()
  const epochs=Array.from({length:16},()=>nodes.map(()=>({probe:[],test:[]})))
  for(const line of raw.trim().split('\n').slice(1)){
    const [epoch,kind,key,self,gold,...cells]=line.split(',')
    assert.ok(!ids.has(key)&&cells.length===17)
    ids.add(key)
    const n=+self
    const hits=nodes.map(i=>{
      const [key,w,y]=cells.slice(i*3,i*3+3)
      if(key==='-1')return null
      if(!book.has(key))book.set(key,[i,+y])
      assert.deepEqual(book.get(key),[i,+y])
      return {key,w:+w,y:+y,owner:i}
    })
    const winners=nodes.map(i=>best([hits[n],hits[i]]))
    winners.push(best(hits))
    assert.deepEqual(winners.map(h=>h?.key??'-1'),cells.slice(12))
    epochs[+epoch][n][kind].push({key,gold:+gold,winners})
  }
  for(const k of ids)assert.ok(!book.has(k))
  for(const block of epochs)for(const p of block)assert.ok(p.probe.length===8&&
    (ds==='bank'?p.test.length===32:[62,63].includes(p.test.length)))
  return {epochs,book}
}

// Incomplete labels are produced by this environment only. A role-specific
// filter passes the selector just the four visible scores and their provenance.
export function world(ds,panel,mode,seed){
  const bad=new Map(),K=ds==='bank'?77:26
  for(const [key,[,label]] of panel.book){
    const h=hash('aen18/'+ds+'/noise/'+seed+'/'+key)
    if(parseInt(h.slice(0,8),16)<.6*2**32)bad.set(key,(label+1+parseInt(h.slice(8,16),16)%(K-1))%K)
  }
  return panel.epochs.map((group,t)=>group.map(({probe,test},n)=>{
    const start=mode==='rotate'?Math.floor(t/4):0
    const damaged=i=>mode!=='clean'&&i!==n&&(i===start||i===(start+1)%4)
    const predict=row=>row.winners.map(h=>h?((damaged(h.owner)&&bad.has(h.key))?bad.get(h.key):h.y):null)
    const prefix=[seed,t,n].join('/')
    const examples=probe.map((row,i)=>{
      const predictions=predict(row).slice(0,4)
      const bias=predictions.reduce((s,y)=>s+Number(y===row.gold)-Number(predictions[n]===row.gold),0)
      const rnd=s=>draw(ds,s+'/'+prefix+'/'+i)
      return {predictions,gold:row.gold,bias,tie:rnd('tie'),audit:rnd('audit')}
    })
    const targets=test.map(row=>({predictions:predict(row),gold:row.gold,
      random:nodes.filter(i=>i!==n)[draw(ds,'random/'+seed+'/'+row.key)%3]}))
    return {examples,targets,jitter:draw(ds,'lag/'+prefix)<2**31?1:3}
  }))
}
