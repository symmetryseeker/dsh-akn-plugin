import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {hash} from '../science/design.mjs'
import {routes} from './network.mjs'
export const read=k=>readFileSync(new URL(k,import.meta.url),'utf8').replaceAll('\r\n','\n')
const prior=k=>read('../intent/evidence/'+k)
export const support=JSON.parse(prior('support.json'))
const old=new Map(support.map(x=>[x.id,x]))
const wrong=support.filter(x=>x.gold!==x.guess)
assert.equal(old.size,770)
assert.equal(wrong.length,339)
assert.ok(support.every(x=>x.guess>=0&&x.guess<77))
export const labels=prior('retrieval.csv').trim().split('\n').slice(1).map((s,i)=>{
  const [id,node,gold]=s.split(',').map(Number)
  assert.ok(i===id&&i%4===node&&gold>=0&&gold<77)
  return gold
})
export const ranks=read('ranks.csv')
assert.equal(hash(ranks),'6e357092eedba9cc1e4158bb8e47e5f2bef99469b297c6aa56df8f2d6d033a39')
export const tasks=ranks.trim().split('\n').slice(1).map((line,id)=>{
  const [key,...fields]=line.split(',')
  assert.ok(+key===id&&fields.length===16)
  const shards=[0,1,2,3].map(owner=>[0,1].map(rank=>{
    const k=owner*4+rank*2
    if(fields[k]===''){assert.equal(fields[k+1],'');return null}
    const id=+fields[k],w=+fields[k+1]
    assert.ok(old.get(id).node===owner&&Number.isSafeInteger(w)&&w>0)
    return {id,w,owner,rev:1}
  }))
  return {id,order:hash('aen14/time/'+id),paths:routes(id,shards)}
}).sort((x,y)=>x.order<y.order?-1:1)
assert.equal(tasks.length,3080)
export function scenario(seed,count){
  const ids=wrong.map(x=>[hash('aen14/error/'+seed+'/'+x.id),x.id])
    .sort(([a],[b])=>a<b?-1:1).slice(0,count).map(x=>x[1])
  const affected=new Set(ids)
  const book=new Map(support.map(x=>{
    const poisoned=affected.has(x.id)
    const label=poisoned?x.guess:x.gold
    return [x.id,{id:x.id,owner:x.node,revisionKey:'B77/'+x.node+'/'+x.id+'/1',
      contentId:String(label),label,poisoned}]
  }))
  const withdrawn=new Set(ids.map(id=>book.get(id).revisionKey))
  return {ids,book,withdrawn}
}
