import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {prepareBatchSource,prepareBatchReview} from '../../../dist/client.js'

const path=f=>new URL(f,import.meta.url)
const text=f=>readFileSync(path(f),'utf8').replaceAll('\r\n','\n')
const sha=t=>createHash('sha256').update(t).digest('hex')
const digest=s=>'sha256:'+sha(s)
const lock=JSON.parse(text('inputs.json'))
for(const [name,pin] of Object.entries(lock.files)) assert.equal(sha(text(name)),pin,name)
const flag=process.argv[2]
assert.equal(lock.tasks.length,16)
assert.equal(lock.tasks.reduce((n,t)=>n+t.counts[2],0),4317)
if(flag==='--verify') {
  console.log('Verified study 84 source pins and sample counts')
  process.exit(0)
}
const models=[0,1,2]
const top=q=>q.indexOf(Math.max(...q))
const datasets={}
for(const t of lock.tasks) {
  const raw=text('panels/'+t.name+'.json')
  const {name,risk,messages}=JSON.parse(raw)
  const hash=sha(raw)
  assert.equal(name,t.name)
  assert.equal(messages.length,t.counts[2])
  assert.equal(risk.length,3)
  assert.ok(risk.every(Number.isSafeInteger))
  for(const row of messages) {
    assert.equal(row.length,3)
    for(const v of row) {
      assert.ok(v.length===t.classes&&v.every(q=>Number.isInteger(q)&&q>=0)&&v.reduce((a,b)=>a+b,0)===4096)
    }
  }
  if(flag==='--panels') continue
  const source=method=>({origin:digest(name+'/model/'+method),method})
  const items=messages.map((_,i)=>digest(t.split+'/'+i))
  const index=new Map(items.map((key,i)=>[key,i]))
  const receivers=models.map(i=>{
    const other=models.filter(m=>m!==i).sort((a,b)=>risk[a]-risk[b])
    const oracle=messages.map(row=>{
      const o=top(row[i])
      const scores=row[0].map((v,k)=>v+row[1][k]+row[2][k])
      const winner=top(scores)
      return scores[winner]*2>scores[o]*3?winner:o
    })
    const modes={}
    for(const mode of ['full','serial','separate','pipeline']) {
      const plan={scope:digest(['AEN84',name,hash,i,...other,mode,64].join('/')),
        revision:'sha256:'+hash,classes:'sha256:'+t.dictionary,task:digest(name),items,
        receiver:source(i),peers:other.map(source),mode,size:t.classes,window:64}
      const channel=other.map((_,slot)=>prepareBatchSource(plan,slot))
      const client=prepareBatchReview(plan)
      const enabled=(slot,id)=>Boolean(channel[slot]&&index.has(id))
      const wire=createHash('sha256')
      const {answers,...info}=client.run(messages.map(r=>r[i]),enabled,(slot,packet)=>{
        const reply=channel[slot].respond(packet,enabled,id=>messages[index.get(id)][other[slot]])
        wire.update(packet).update(reply)
        return reply
      })
      assert.deepEqual(answers,oracle)
      modes[mode]={...info,wire:wire.digest('hex')}
      channel.forEach(c=>c.retire())
      client.retire()
    }
    return {other,oracle,modes}
  })
  datasets[name]={hash,receivers}
}
if(flag==='--panels') {
  console.log('Verified all unscored model reports')
} else {
  assert.ok(['--write','--check'].includes(flag))
  const result=JSON.stringify(datasets)+'\n'
  if(flag==='--write') writeFileSync(path('frames.json'),result,{flag:'wx'})
  assert.equal(result,text('frames.json'))
  console.log('All four transport policies reproduced the full decisions')
}
