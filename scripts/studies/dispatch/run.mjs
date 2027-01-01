import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {prepareProgressiveReview,encodeReviewFragment,prepareBatchReview,
        prepareBatchSource,selectReviewTransport} from '../../../dist/client.js'

const path=f=>new URL(f,import.meta.url)
const text=f=>readFileSync(path(f),'utf8').replaceAll('\r\n','\n')
const sha=t=>createHash('sha256').update(t).digest('hex')
const digest=t=>'sha256:'+sha(t)
const lock=JSON.parse(text('inputs.json'))
for(const [file,pin] of Object.entries(lock.files)) assert.equal(sha(text(file)),pin,file)
assert.equal(lock.tasks.length,17)
assert.equal(lock.tasks.reduce((s,t)=>s+t.sizes[2],0),5290)
const flag=process.argv[2]
if(flag==='--verify') {
  console.log('Verified 17 UCR registrations, sources and protocol')
  process.exit(0)
}
assert.ok(['--freeze','--plans','--write','--check'].includes(flag))
const widths=[1,4,16,64,256]
const score=flag==='--write'||flag==='--check'
const models=[0,1,2]
const top=x=>x.indexOf(Math.max(...x))
const readPanel=t=>JSON.parse(text('panels/'+t.name+'.json'))
const peer=(t,method)=>({origin:digest(t.name+'/'+method),method})
const header=(t,i,order)=>({task:digest(t.name),classes:'sha256:'+t.dictionary,
  revision:digest('AEN85/model/'+t.name),size:t.classes,receiver:peer(t,i),peers:order.map(j=>peer(t,j))})

function calibrate(t,i,{calibration,risk}) {
  const order=models.filter(j=>j!==i).sort((a,b)=>risk[a]-risk[b])
  const tag=header(t,i,order)
  const profile=digest(JSON.stringify([tag,risk,calibration]))
  const exits={n:calibration.length,serialSecond:0,prefixSecond:0,firstDetail:0,secondDetail:0}
  for(const [j,row] of calibration.entries()) {
    const state={task:tag.task,classes:tag.classes,revision:tag.revision,scope:profile,item:digest('cal/'+t.name+'/'+j)}
    const local={...state,...tag.receiver,units:row[i]}
    const call=mode=>prepareProgressiveReview({...tag,...state,mode}).decide(local,()=>state,
      (p,op)=>({...state,...p,op,payload:encodeReviewFragment(row[p.method],op)}))
    const e=call('serial'),b=call('progressive')
    assert.equal(e.answer,b.answer)
    exits.serialSecond+=Number(e.path.includes(3))
    exits.prefixSecond+=Number(b.path.includes(4))
    exits.firstDetail+=Number(b.path.includes(2))
    exits.secondDetail+=Number(b.path.includes(5))
  }
  let start=0
  const sessions=[]
  for(const width of widths) {
    const rows=Math.min(width,t.sizes[2]-start)
    if(rows<=0) break
    const scope=digest([profile,t.split,start,rows,64].join('/'))
    const price=selectReviewTransport({scope,profile,calibration:{profile,exits},size:t.classes,rows,
      window:64,extraBytes:0,budget:65536},()=>scope)
    assert.notEqual(price.mode,'defer')
    sessions.push({start,rows,...price})
    start+=rows
  }
  assert.equal(start,t.sizes[2])
  return {order,exits,sessions}
}

function run(t,i,order,session,rows) {
  const items=rows.map((_,k)=>digest(t.split+'/'+(k+session.start)))
  const ix=new Map(items.map((x,k)=>[x,k]))
  const answers=rows.map(r=>{
    const v=r[0].map((x,k)=>x+r[1][k]+r[2][k])
    const o=top(r[i]),c=top(v)
    return 2*v[c]>3*v[o]?c:o
  })
  const traces={}
  for(const mode of ['serial','pipeline']) {
    const scope=digest(['AEN84',t.name,session.scope,i,...order,mode,64].join('/'))
    const config={...header(t,i,order),scope,items,mode,window:64}
    const senders=order.map((_,slot)=>prepareBatchSource(config,slot))
    const reviewer=prepareBatchReview(config)
    const active=(slot,id)=>!!senders[slot]&&ix.has(id)
    const wire=createHash('sha256')
    const {answers:actual,...c}=reviewer.run(rows.map(r=>r[i]),active,(slot,req)=>{
      const reply=senders[slot].respond(req,active,id=>rows[ix.get(id)][order[slot]])
      wire.update(req).update(reply)
      return reply
    })
    assert.deepEqual(actual,answers)
    const bytes=c.requestBytes+c.replyBytes
    assert.ok(session[mode].minimum<=bytes&&bytes<=session[mode].maximum)
    if(mode===session.mode) assert.ok(bytes<=session.reserved)
    traces[mode]={...c,wire:wire.digest('hex')}
    reviewer.retire()
    senders.forEach(s=>s.retire())
  }
  return {answers,...traces}
}

function compare(f,data,create) {
  const blob=JSON.stringify(data)+'\n'
  if(create) writeFileSync(path(f),blob,{flag:'wx'})
  assert.equal(text(f),blob)
}
const frozen={}
for(const t of lock.tasks) {
  const panel=readPanel(t)
  assert.equal(t.name,panel.name)
  assert.equal(panel.calibration.length,t.sizes[1])
  assert.equal(panel.messages.length,t.sizes[2])
  frozen[t.name]={digest:sha(text('panels/'+t.name+'.json')),
    routes:models.map(i=>calibrate(t,i,panel))}
}
compare('plans.json',frozen,flag==='--freeze')
console.log('All dispatch plans verified using calibration only')
if(score) {
  const records={}
  for(const t of lock.tasks) {
    const {messages}=readPanel(t)
    records[t.name]=frozen[t.name].routes.map(({order,sessions},i)=>
      sessions.map(s=>run(t,i,order,s,messages.slice(s.start,s.start+s.rows))))
  }
  compare('frames.json',records,flag==='--write')
  console.log('Replayed every dispatch, admissible cost interval and complete decision')
}
