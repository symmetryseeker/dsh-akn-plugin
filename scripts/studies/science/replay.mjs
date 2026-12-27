import assert from 'node:assert/strict'
import {readFileSync, writeFileSync} from 'node:fs'
import {hash, models, hosts, datasets, panelHash, checkPacket} from './design.mjs'
import {fit, decisions, revisionGate, all} from './policy.mjs'
const file=s=>new URL('./evidence/'+s,import.meta.url)
const raw=f=>readFileSync(f,'utf8').replaceAll('\r\n','\n')
const load=name=>JSON.parse(raw(file(name+'.json')))
const rows=load('rows'), notes=load('notes'), lock=load('lock'), usage=load('usage')
assert.equal(hash(raw(new URL('policy.mjs',import.meta.url))),lock.policy)
assert.equal(lock.panelHash,panelHash)
assert.equal(new Set(usage.map(c=>c.id)).size,504)
assert.equal(usage.length,504)
assert.equal(notes.length,8)
assert.equal(new Set(notes.map(n=>n.ds+'/'+n.owner)).size,8)
for(const n of notes){
  assert.ok(all.includes(n.owner)&&datasets.includes(n.ds))
  if(!n.advice) continue
  assert.ok(checkPacket(n.advice)&&n.level==='H0')
  assert.equal(n.id,hash([[n.ds,n.owner,'train'].join('/'),n.advice]))
  assert.ok(revisionGate(n,'eligible'))
  for(const mutation of ['split','duplicate','revoke'])assert.equal(revisionGate(n,'eligible',mutation),false)
}
assert.equal(rows.length,352)
for(const ds of datasets){
  const source=rows.filter(r=>r.ds===ds)
  assert.equal(new Set(source.map(r=>r.id)).size,176)
  for(const split of ['validation','test']){
    const part=source.filter(r=>r.split===split)
    assert.equal(part.length,split==='test'?128:48)
    for(const [i,r] of part.entries()){
      assert.equal(r.batch,Math.floor(i/8))
      assert.match(r.gold,/^[A-D]$/)
      assert.ok(!r.id.includes(','))
      for(const arm of (split==='test'?['none','self','peer']:['self','peer']))assert.match(r[arm],/^[A-D-]{4}$/)
    }
  }
}
const plan=fit(rows,notes)
assert.deepEqual(plan,lock.plan)
const scores=[]
for(const r of rows.filter(r=>r.split==='test'))for(const i of all){
  const out=decisions(r,i,plan)
  scores.push({ds:r.ds,id:r.id,batch:r.batch,node:i,gold:r.gold,...out})
}
assert.equal(scores.length,1024)
const keys=Object.keys(scores[0])
const csv=[keys.join(','),...scores.map(r=>keys.map(k=>r[k]??'').join(','))].join('\n')+'\n'
if(process.argv.includes('--write'))writeFileSync(file('scores.csv'),csv)
else assert.equal(raw(file('scores.csv'))===csv,true,'Paired outputs changed')
console.log('Verified',hosts.map((h,i)=>h+'/'+models[i]).join(', '),scores.length,'paired test positions')
