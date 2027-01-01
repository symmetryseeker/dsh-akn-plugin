// Verify the public partitions and decisions independently of the Python scorer.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'

const read=f=>readFileSync(new URL(f,import.meta.url),'utf8').replaceAll('\r\n','\n')
const json=f=>JSON.parse(read(f))
const lines=f=>read(f).trimEnd().split('\n').slice(1)
for(const [f,sha] of Object.entries(json('digests.json')))
  assert.equal(createHash('sha256').update(read(f)).digest('hex'),sha,f)

const summary=json('summary.json'), keys='PHAQTUWG', choices=new Map()
for(const line of lines('choices.csv')){
  const [pattern,reason,...arms]=line.split(',')
  const slots=Object.fromEntries(Array.from(keys,(key,i)=>[key,[...arms[i]].map(c=>c==='-'?-1:parseInt(c,16))]))
  assert.deepEqual(slots.Q,slots.W)
  if(reason==='unique') assert.deepEqual(slots.Q,slots.H)
  if(reason==='tie') assert(slots.Q[0]>=0 && slots.Q[0]<4)
  choices.set(pattern,{reason,slots})
}
const counts=new Map(), requests={unique:0,tie:0,missing:0}
for(const line of lines('grades.csv')){
  const [item,signature,mask,size]=line.split(',')
  const n=Number(size), bits=Number(mask), {reason,slots}=choices.get(signature)
  const row=counts.get(item)??{}
  const add=(k,v)=>row[k]=(row[k]??0)+v
  add('blocks',n)
  requests[reason]+=n
  const hit=j=>j>=0 && !!(bits&(1<<j))
  add(reason+'Changed',n*(slots.H[0]!==slots.Q[0]))
  add(reason+'Gain',n*(hit(slots.Q[0])&&!hit(slots.H[0])))
  add(reason+'Loss',n*(hit(slots.H[0])&&!hit(slots.Q[0])))
  for(const k of keys) for(let m=0;m<2;m++){
    const got=hit(slots[k][m]),q=hit(slots.Q[m])
    add(k+m,n*got)
    add('gain'+k+m,n*(q&&!got))
    add('loss'+k+m,n*(!q&&got))
    add('missing'+k+m,n*(slots[k][m]===-1))
  }
  counts.set(item,row)
}
assert.equal(counts.size,128)
const total=k=>[...counts.values()].reduce((s,row)=>s+(row[k]??0),0)
const head=read('by-question.csv').split('\n')[0].split(',')
const roster=new Set()
for(const line of lines('by-question.csv')){
  const fields=line.split(','), i=fields[0], row=counts.get(i)
  assert.equal(row.blocks,1250)
  for(const [k,v] of Object.entries(row)) assert.equal(+fields[head.indexOf(k)],v,k)
  roster.add(i)
}
assert.equal(roster.size,128)
for(const r in requests){
  const stats=summary.vsDelegation[r]
  assert.equal(requests[r],stats.blocks)
  for(const k of ['Changed','Gain','Loss']) assert.equal(total(r+k),stats[k])
}
const requested=requests.tie+requests.missing
assert.deepEqual(summary.weakSlots,{Q:4*requested,T:requested,W:4*total('blocks')})
const near=(x,y,eps=1e-8)=>assert(Math.abs(x-y)<eps,'Numerical mismatch '+x+' versus '+y)
for(const k of keys){
  const r=summary.arms[k]
  assert.deepEqual(r.correct,[0,1].map(m=>total(k+m)))
  assert.deepEqual(r.missing,[0,1].map(m=>total('missing'+k+m)))
  const stats=r.Qminus
  for(const metric of ['gain','loss'])
    assert.deepEqual(stats[metric==='gain'?'gains':'losses'],[0,1].map(m=>total(metric+k+m)))
  near(stats.utilityPer1000,(stats.gains[0]+stats.gains[1]-2*(stats.losses[0]+stats.losses[1]))/320)
  const diffs=[...counts.values()].map(c=>(c.Q0+c.Q1-c[k+0]-c[k+1])/2500)
  const mean=diffs.reduce((s,v)=>s+v,0)/128
  near(mean,stats.delta)
  if(k!=='P'&&k!=='H') continue
  const se=Math.sqrt(diffs.reduce((s,v)=>s+(v-mean)**2,0)/(127*128))
  const margin=k==='H'?.005:.01
  const threshold=(mean-margin)/se
  // Numeric Student tail integration with a midpoint grid (127 df).
  function integral(a){
    const step=(Math.PI/2-a)/40000
    let area=0
    for(let i=0;i<40000;i++) area+=Math.cos(a+(i+.5)*step)**126
    return area*step
  }
  const norm=2*integral(0)
  const p=t=>integral(Math.atan(t/Math.sqrt(127)))/norm
  near(p(threshold),stats.p,Math.max(1e-19,stats.p*1e-6))
  near(p((stats.ci95[1]-mean)/se),.025,1e-7)
  near(p((mean-stats.ci95[0])/se),.025,1e-7)
  assert.equal(stats.passed,p(threshold)<.025)
}
assert.equal(summary.jointPass,summary.arms.H.Qminus.passed&&summary.arms.P.Qminus.passed)
console.log('Independent audit agrees on 128 paired questions, traffic, transitions and Student tails')
