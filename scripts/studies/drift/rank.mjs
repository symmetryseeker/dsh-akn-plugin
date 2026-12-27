import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {createEpisodeIndex,compareHits} from '../../../packages/client/src/history.ts'
import {hash} from '../science/design.mjs'
const stop=new Set('a an the i my on in to from is are it with do can you me what how of for and this that'.split(' '))
const words=text=>(text.toLowerCase().match(/[a-z0-9]+/g)??[]).filter(x=>!stop.has(x))
const pins={bank:'3e1d0af9858852cff74242399c847868bbe3e777ca20e6356f5cd80618a5700d',
  digits:'5bc22ffaee338fb4a109d3674495ca7e0f8cadc74b3aca75540ed399d0d68278'}
const pack=x=>x?[x.key,x.score,x.label]:[-1,0,-1]
function top(ds,docs,epoch){
  const labels=new Map(docs.map(x=>[x.key,x.label]))
  const fresh=new Set(docs.filter(x=>x.t===epoch).map(x=>x.key))
  const ids=['0','1','2','3']
  if(ds==='bank'){
    const index=createEpisodeIndex(docs.map(({key,source,x})=>({key,source,terms:words(x)})))
    const attach=h=>h?{...h,score:Math.round(1e9*h.score),label:labels.get(h.key)}:null
    return x=>ids.map(i=>{
      const ranked=index.rank(words(x),[i])
      return [attach(ranked[0]),attach(ranked.find(h=>fresh.has(h.key)))]
    })
  }
  return x=>{
    const result=ids.map(()=>[null,null])
    for(const d of docs){
      let s=20000
      for(let k=0;k<64;k++)s-=(x[k]-d.x[k])**2
      const best=result[+d.source]
      const h={key:d.key,score:s,label:d.label}
      if(!best[0]||compareHits(h,best[0])<0)best[0]=h
      if(d.t===epoch&&(!best[1]||compareHits(h,best[1])<0))best[1]=h
    }
    return result
  }
}
for(const [ds,pin] of Object.entries(pins)){
  const raw=readFileSync(new URL('../../../.work/study16/'+ds+'.json',import.meta.url),'utf8')
  assert.equal(hash(raw),pin)
  const {train,test}=JSON.parse(raw)
  const docs=[],out=[['epoch','role','id','receiver','gold',...[0,1,2,3].flatMap(n=>['full','new'].flatMap(s=>['ID','score','label'].map(z=>s+n+z)))]]
  for(let t=0;t<16;t++){
    const next=train.slice(224*t,224*(t+1))
    next.slice(0,192).forEach(([id,x,label],j)=>docs.push({key:String(id),x,label,t,source:String(j%4)}))
    const rank=top(ds,docs,t)
    for(const [role,items] of [['probe',next.slice(192)],['test',test.filter((_,j)=>j%16===t)]]){
      for(const [j,[id,x,y]] of items.entries()){
        const hits=rank(x)
        if(t===0)for(const [a,b] of hits)assert.deepEqual(a,b)
        out.push([t,role,id,j%4,y,...hits.flatMap(([a,b])=>[...pack(a),...pack(b)])])
      }
    }
  }
  const csv=out.map(r=>r.join(',')).join('\n')+'\n'
  const path=new URL(ds+'.csv',import.meta.url)
  if(process.argv.includes('--write'))writeFileSync(path,csv,{flag:'wx'})
  assert.equal(hash(readFileSync(path,'utf8').replaceAll('\r\n','\n')),hash(csv))
  console.log(ds,out.length-1,hash(csv))
}
