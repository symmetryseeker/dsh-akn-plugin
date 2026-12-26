// Offline job enumeration. No test labels are opened here.
import {readFileSync,existsSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {hash,models,hosts} from '../science/design.mjs'
import {prompt,buildCalls} from './prompts.mjs'
export {hash,models,hosts}
export const root=fileURLToPath(new URL('../../../.work/study13/',import.meta.url))
export const file=name=>join(root,name)
export const read=name=>readFileSync(file(name),'utf8')
export const get=name=>JSON.parse(read(name))
export const lines=name=>existsSync(file(name))?read(name).split('\n').filter(Boolean).map(JSON.parse):[]
const published=name=>JSON.parse(readFileSync(new URL(name+'.json',import.meta.url),'utf8'))
export const plan=published('schedule')
export const pin=published('panel')
export const routes=['completions','messages','responses','native']
export function freeze(name,x){
  const raw=JSON.stringify(x)+'\n'
  if(!existsSync(file(name)))writeFileSync(file(name),raw,{flag:'wx'})
  assert.equal(hash(read(name)),hash(raw),'Conflicting '+name)
}
export function blind(){
  const s=read('blind.json')
  assert.equal(hash(s),plan.panel)
  assert.equal(hash(s),pin.commitments.blind)
  return JSON.parse(s)
}
export function schedule(){
  const s=read('schedule.json')
  assert.equal(hash(s),plan.schedule)
  return JSON.parse(s)
}
function job(phase,pool,q,p,index){
  const {uid,node}=q
  const id=[phase,pool,node,uid,index].join('/')
  return {...p,uid,node,pool,id,key:hash([models[node],id,p.text])}
}
export function historyJobs(node,until=28){
  const {pools,labels}=blind()
  return pools.slice(0,until).flatMap(({support},pool)=>support.filter(q=>q.node===node)
    .map(q=>job('history',pool,q,prompt(labels,q),0)))
}
export function testJobs(node,until=28,seal=get('sealed.json')){
  assert.equal(seal.schedule,plan.schedule)
  assert.equal(seal.pools.length,28)
  const {pools,labels}=blind()
  const mapping=new Map(schedule().map(r=>[r.uid,r]))
  return pools.slice(0,until).flatMap(({queries,support},pool)=>{
    const records=seal.pools[pool].records
    assert.equal(records.length,448)
    const book=new Map(records.map((r,j)=>{
      assert.equal(r.uid,support[j].uid)
      return [r.uid,{...r,pool,text:support[j].text}]
    }))
    return queries.filter(q=>q.node===node).flatMap(q=>{
      const route=mapping.get(q.uid)
      assert.equal(route.pool,pool)
      return buildCalls(labels,q,route,book).map((p,i)=>job('test',pool,q,p,i))
    })
  })
}
export const logName=(phase,i)=>phase+'-'+i+'.jsonl'
export function verify(row,j){
  assert.ok(row.id===j.id&&row.key===j.key&&row.node===j.node&&row.model===models[j.node])
  assert.ok(Number.isInteger(row.answer)&&row.answer>=-2&&row.answer<=150)
  assert.ok(Number.isInteger(row.attempt)&&row.attempt>=1&&row.attempt<=4)
  if(row.answer===-2)assert.ok(row.attempt===4&&row.route===null&&!row.received)
  else assert.ok(row.route===routes[j.node]&&row.received===!!j.note)
}
export function completed(phase,i,jobs,pool=null){
  const rows=lines(logName(phase,i)).filter(x=>pool===null||x.id.startsWith(phase+'/'+pool+'/'))
  const tasks=new Map(jobs.map(j=>[j.id,j]))
  const byId=new Map()
  for(const x of rows){
    assert.ok(tasks.has(x.id)&&!byId.has(x.id),'Unexpected/repeated result')
    verify(x,tasks.get(x.id))
    byId.set(x.id,x)
  }
  assert.equal(byId.size,jobs.length,'Incomplete ledger')
  return byId
}
