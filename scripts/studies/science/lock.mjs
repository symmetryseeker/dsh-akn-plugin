import { hash, panelHash, datasets, hosts, sender, reflect, solve, withNote, models, checkPacket } from './design.mjs'
import { fit, revisionGate } from './policy.mjs'
import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs'
import assert from 'node:assert/strict'
const root='.work/study10/'
const read=k=>readFileSync(root+k,'utf8')
const lines=k=>read(k).trim().split('\n').map(JSON.parse)
assert.equal(hash(read('panel.json')),panelHash)
const panel=JSON.parse(read('panel.json'))
const calls=lines('calls.jsonl'),byId=new Map(calls.map(c=>[c.id,c]))
assert.equal(calls.length,byId.size)
const full=process.argv.includes('--full')
const receipts=lines('receipts.jsonl')
assert.equal(receipts.length,8)
function verify(id,i,prompt,note=''){
  const row=byId.get(id)
  assert.ok(row,'Missing '+id)
  assert.equal(row.key,hash([hosts[i],models[i],withNote(prompt,note,i)]))
  assert.equal(row.received,!!note)
  assert.equal(row.route,['completions','messages','responses','native'][i])
  if(!id.endsWith('/advice'))assert.match(row.answer,/^(?:[A-D]{8}|--------)$/)
  return row.answer
}
const notes=[]
for(const ds of datasets)for(const [owner] of hosts.entries()){
  const prefix=[ds,owner,'train'].join('/')
  const examples=panel[ds].train.slice(16*owner,16*(owner+1))
  const answers=[0,1].map(k=>verify(prefix+'/'+k,owner,solve(examples.slice(8*k,8*k+8)))).join('')
  const advice=verify(prefix+'/advice',owner,reflect(examples,answers))
  const packet=receipts.find(x=>x.id===hash([prefix,advice]))
  assert.ok(packet&&packet.advice===advice)
  const n={ds,owner,...packet}
  if(advice){
    assert.ok(checkPacket(advice)&&packet.level==='H0'&&revisionGate(n,'eligible'))
    for(const error of ['duplicate','split','revoke']) assert.ok(!revisionGate(n,'eligible',error))
  }
  notes.push(n)
}
const rows=[]
for(const ds of datasets)for(const split of (full?['validation','test']:['validation'])){
  const src=panel[ds][split]
  for(let j=0;j<src.length;j+=8){
    const group=src.slice(j,j+8)
    const outputs={}
    for(const arm of (split==='test'?['none','self','peer']:['self','peer'])){
      outputs[arm]=hosts.map((_,i)=>{
        const owner=arm==='self'?i:sender(ds,i)
        const note=arm==='none'?'':notes.find(x=>x.ds===ds&&x.owner===owner).advice
        return verify([ds,i,split,arm,j/8].join('/'),i,solve(group),note)
      })
    }
    for(const [k,x] of group.entries())rows.push({ds,split,batch:j/8,id:x.id,gold:x.gold,
      ...Object.fromEntries(Object.entries(outputs).map(([arm,ys])=>[arm,ys.map(y=>y[k]).join('')]))})
  }
}
const plan=fit(rows,notes)
const lock={receipts:hash(read('receipts.jsonl')),validation:hash(calls.filter(x=>!x.id.includes('/test/'))),
  panelHash,policy:hash(readFileSync(new URL('policy.mjs',import.meta.url),'utf8').replaceAll('\r\n','\n')),plan}
assert.equal(calls.length,full?504:120)
if(!full&&!existsSync(root+'lock.json'))writeFileSync(root+'lock.json',JSON.stringify(lock,null,2)+'\n',{flag:'wx'})
assert.deepEqual(JSON.parse(read('lock.json')),lock)
console.log('verified',calls.length,'calls, plan',hash(lock))
for(const [ds,s] of Object.entries(plan)) console.log(ds,s.scores,s.nodes.map(x=>[x.transfer.net,x.adopt,x.cooperative.decision]))
if(full){
  const dir=new URL('./evidence/',import.meta.url)
  mkdirSync(dir,{recursive:true})
  const usage=calls.map(({id,input,output,received,retries,ms,route})=>({id,input,output,received,retries,ms,route}))
  for(const [file,x] of Object.entries({rows,notes,lock,usage}))writeFileSync(new URL(file+'.json',dir),JSON.stringify(x,null,2)+'\n')
}
