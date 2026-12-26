import assert from 'node:assert/strict'
import {createEpisodeIndex,compareHits} from '../../../packages/client/src/history.ts'
import {hosts,models,arms,hash,frozen,code,batches,path,json,input,data,previous} from './design.mjs'
import {unpack} from './packets.mjs'
import {existsSync} from 'node:fs'
const skip=new Set('a an the i my on in to from is are it with do can you me what how of for and this that'.split(' '))
const terms=text=>(text.toLowerCase().match(/[a-z0-9]+/g)??[]).filter(w=>!skip.has(w))
const sources=hosts.map((_,i)=>String(i))
export function retrieve(past,targets){
  const index=createEpisodeIndex(past.map(r=>({key:String(r.id),source:String(r.node),terms:terms(r.text)})))
  return targets.map(({id,text,node})=>{
    const q=terms(text)
    const tops=sources.map(s=>index.rank(q,[s])[0])
    const best=tops.filter(Boolean).sort(compareHits)[0]
    assert.deepEqual(best,index.rank(q,sources)[0])
    return {id,node,local:tops[node]?+tops[node].key:null,network:best?+best.key:null}
  })
}
export function build(past,live,labels){
  const queries=live.map(({id,text,node})=>({id,text,node}))
  const routes=retrieve(past,queries)
  const byId=new Map(routes.map(r=>[r.id,r]))
  const book=new Map(past.map(r=>[r.id,r]))
  const jobs=batches(queries,labels,'test').flatMap(j=>arms.map(arm=>{
    const note=arm==='none'?'':j.group.map(({id},k)=>{
      const r=byId.get(id)
      const x=book.get(arm==='local'?r.local:r.network)
      const label=x&&(arm==='raw'?x.guess:x.gold)
      return (k+1)+'. '+(x?x.text+' -> '+(label<0?'unknown':code(label)):'No match.')
    }).join(' | ')
    return {...j,id:j.id+'/'+arm,note}
  }))
  return {routes,jobs}
}
export const requests=jobs=>jobs.map(j=>[j.id,hash([models[j.node],input(j.task,j.note,j.node)])])
export function loadTest(freeze=false){
  const seal=json('seal.json')
  const past=unpack(previous(),seal)
  const {routes,jobs}=build(past,data(true).live,data().labels)
  assert.equal(jobs.length,176)
  const plan={prior:hash(seal),routes:hash(routes),requests:requests(jobs)}
  if(!freeze)assert.ok(existsSync(path('plan.json')))
  frozen('plan.json',plan)
  if(freeze)console.log('Frozen',hash(plan),new Set(plan.requests.map(x=>x[1])).size,'unique requests')
  return jobs
}
if(process.argv[2]==='freeze')loadTest(true)
