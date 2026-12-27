import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {hash,hosts,models,datasets,withNote} from './design.mjs'
import {singleJobs} from './single.mjs'
import {all,decisions} from './policy.mjs'
const file=f=>new URL('./evidence/'+f,import.meta.url)
const read=f=>readFileSync(f,'utf8').replaceAll('\r\n','\n')
const evidence=f=>JSON.parse(read(file(f+'.json')))
const pack=process.argv.includes('--pack')
const prior=evidence('rows')
const lock=evidence('lock'),notes=evidence('notes')
if(pack){
  const raw=read('.work/study10/extra.json')
  const panel=JSON.parse(raw)
  const ledger=read('.work/study10/single.jsonl').trim().split('\n').map(JSON.parse)
  const calls=new Map(ledger.map(r=>[r.id,r]))
  assert.equal(calls.size,288)
  assert.equal(calls.size,ledger.length)
  const getNote=(ds,owner)=>notes.find(x=>x.ds===ds&&x.owner===owner).advice
  const jobs=singleJobs(raw,lock,getNote)
  for(const {id,i,prompt,note} of jobs){
    const r=calls.get(id)
    assert.ok(r,id)
    assert.equal(r.key,hash([hosts[i],models[i],withNote(prompt,note,i)]))
    assert.equal(r.received,!!note)
    assert.equal(r.route,['completions','messages','responses','native'][i])
    assert.match(r.answer,/^[A-D-]$/)
  }
  const data=datasets.flatMap(ds=>panel[ds].map((x,index)=>{
    const predictions=arm=>all.map(i=>calls.get([ds,i,'single',arm,index].join('/'))?.answer??'').join('')
    return {ds,id:x.id,gold:x.gold,self:predictions('self'),alternate:predictions('peer')}
  }))
  writeFileSync(file('single.json'),JSON.stringify(data,null,2)+'\n')
  writeFileSync(file('single-usage.json'),JSON.stringify(ledger.map(({id,route,received,input,output,ms,retries})=>
    ({id,route,received,input,output,ms,retries})),null,2)+'\n')
}
const rows=evidence('single')
const usage=evidence('single-usage')
assert.equal(rows.length,64)
assert.equal(usage.length,288)
assert.equal(new Set(usage.map(r=>r.id)).size,288)
assert.equal(new Set(rows.map(r=>r.ds+'/'+r.id)).size,64)
const scores=[]
for(const ds of datasets){
  assert.equal(rows.filter(r=>r.ds===ds).length,32)
  const enabled=lock.plan[ds].nodes.filter(x=>x.adopt).length
  for(const r of rows.filter(x=>x.ds===ds)){
    assert.ok(!prior.some(x=>x.id===r.id&&x.ds===r.ds))
    assert.match(r.gold,/^[A-D]$/)
    assert.match(r.self,/^[A-D-]{4}$/)
    assert.equal(r.alternate.length,enabled)
    assert.match(r.alternate,/^[A-D-]*$/)
    let p=0
    const peer=all.map(i=>lock.plan[ds].nodes[i].adopt?r.alternate[p++]:r.self[i]).join('')
    for(const i of all){
      const {none,peer:omitted,...out}=decisions({...r,none:'----',peer},i,lock.plan)
      scores.push({ds,id:r.id,node:i,gold:r.gold,...out})
    }
  }
}
const keys=Object.keys(scores[0])
const csv=[keys.join(','),...scores.map(r=>keys.map(k=>r[k]??'').join(','))].join('\n')+'\n'
if(pack)writeFileSync(file('single-scores.csv'),csv)
else assert.equal(read(file('single-scores.csv'))===csv,true,'Single scores changed')
for(const i of [...all,'all']){
  const data=scores.filter(r=>i==='all'||r.node===i)
  console.log(i,keys.slice(4).map(k=>{
    const xs=data.filter(r=>r[k])
    const correct=xs.filter(r=>r[k]===r.gold).length
    const gain=xs.filter(r=>r[k]===r.gold&&r.self!==r.gold).length
    const loss=xs.filter(r=>r[k]!==r.gold&&r.self===r.gold).length
    return k+'='+correct+'(+'+gain+'/-'+loss+')'
  }).join(' '))
}