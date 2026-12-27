// Enumerate all possible single-peer scopes without inspecting the answer.
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {createEpisodeIndex,compareHits} from '../../../packages/client/src/history.ts'
import {hash} from '../science/design.mjs'
const pins={bank:'a36148e3e562bbb03e061f086e09a3bfe96d9c46d339c2955abbeee99b53d162',
  letter:'988602056092bc374a2f5e6607faee28ebe033e551489ae58aa8cd156f087f5f'}
const nodes=['0','1','2','3']
const stop=new Set('a an the i my on in to from is are it with do can you me what how of for and this that'.split(' '))
const terms=x=>x.toLowerCase().match(/[a-z0-9]+/g)?.filter(k=>!stop.has(k))??[]
const id=x=>x?.key??'-1'
const best=xs=>xs.filter(Boolean).sort(compareHits)[0]

function scorer(name,docs){
  if(name==='bank'){
    const global=createEpisodeIndex(docs.map(({source,key,x})=>({source,key,terms:terms(x)})))
    return x=>{
      const q=terms(x)
      return sources=>global.rank(q,sources)[0]
    }
  }
  return x=>{
    const rows=docs.map(d=>{
      let score=4000
      for(let k=0;k<16;k++)score-=(x[k]-d.x[k])**2
      return {key:d.key,source:d.source,score}
    })
    return sources=>{
      let highest
      for(const hit of rows)if(sources.includes(hit.source)&&(!highest||compareHits(hit,highest)<0))highest=hit
      return highest
    }
  }
}
for(const [name,pin] of Object.entries(pins)){
  const text=readFileSync(new URL('../../../.work/study18/'+name+'.json',import.meta.url),'utf8')
  assert.equal(hash(text),pin)
  const {train,test}=JSON.parse(text)
  const docs=[],labels=new Map()
  const lines=[['epoch','kind','row','self','gold',...nodes.flatMap(i=>['id'+i,'score'+i,'label'+i]),
    ...nodes.map(i=>'pair'+i),'pooled']]
  const per=test.length/16
  for(let t=0;t<16;t++){
    const next=train.slice(t*224,(t+1)*224)
    next.slice(0,192).forEach(([k,x,y],i)=>{
      labels.set(String(k),y)
      docs.push({key:String(k),source:String(i%4),x})
    })
    const score=scorer(name,docs)
    for(const [kind,group] of [['probe',next.slice(192)],['test',test.slice(t*per,(t+1)*per)]]){
      for(const [idx,[k,x,y]] of group.entries()){
        const self=idx%4,rank=score(x)
        const top=nodes.map(i=>rank([i]))
        const pair=nodes.map((s,i)=>{
          const pooled=rank(i===self?[s]:[String(self),s])
          assert.equal(id(pooled),id(best([top[self],top[i]])))
          return id(pooled)
        })
        const full=id(rank(nodes))
        assert.equal(full,id(best(top)))
        lines.push([t,kind,k,self,y,...top.flatMap(h=>h?[h.key,Math.round(h.score*(name==='bank'?1e9:1)),labels.get(h.key)]:[-1,0,-1]),...pair,full])
      }
    }
  }
  const csv=lines.map(row=>row.join(',')).join('\n')+'\n'
  const file=new URL(name+'.csv',import.meta.url)
  if(process.argv.includes('--write'))writeFileSync(file,csv,{flag:'wx'})
  assert.equal(hash(readFileSync(file,'utf8').replaceAll('\r\n','\n')),hash(csv))
  console.log(name,lines.length-1,'sharded and centralized winners match for every scope',hash(csv))
}
