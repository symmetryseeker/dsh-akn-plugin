// Exhaust all possible labels per query. Independently integrate the state table.
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

const read=k=>readFileSync(new URL(k,import.meta.url))
const json=k=>JSON.parse(read(k))
const sha=x=>createHash('sha256').update(x).digest('hex')
const list=(n,f)=>Array.from({length:n},(_,j)=>f(j))
const sum=xs=>xs.reduce((a,b)=>a+b,0)
const blind=process.argv.includes('--blind')
const lock=json('lock.json')
for(const k of ['pred.gz','messages.gz','inputs.json','exchange.json','routes.json','limits.json'])
  assert.equal(sha(read(k)),lock[k])
const spec=json('inputs.json'),limits=json('limits.json'),routes=json('routes.json')
const raw=gunzipSync(read('messages.gz')),pred=gunzipSync(read('pred.gz'))
assert.equal(sha(raw),json('exchange.json').readback)
const packets=JSON.parse(raw)
const y=blind?null:gunzipSync(read('labels.gz'))
if(y) assert.equal(sha(y),spec.truth)
const scores=blind?null:json('results.json')
const keys=[...'GKQMWT'], zero=()=>Object.fromEntries(keys.map(k=>[k,0]))
const utility=(p,z,t)=>p===z?0:z===t?990:p===t?-1510:-10
const effects=Object.fromEntries(keys.slice(1).map(k=>[k,[]]))
let head=0,target=0
for(const [name,msg] of Object.entries(packets)) {
  const n=spec.sources[name].unique, count=spec.sources[name].labels.length
  const errors=msg.map(rows=>rows.slice(0,6).filter(r=>r[2]!==r[3]).length)
  assert.deepEqual(errors,routes[name].errors)
  const algorithms=list(4,zero),stay=zero(),change=zero()
  const metrics={correct:zero(),fixes:zero(),harms:zero(),changes:zero(),value:zero()}
  let low=0,high=0,flips=0,initial=0
  for(let j=0;j<n;j++) {
    const gaps=Array(count).fill(0)
    for(let a=0;a<4;a++) {
      const b=head+125*(a*n+j),p=pred[b],t=y?.[target+j]
      if(t===p) initial++
      for(let u=0;u<9;u++) {
        const c=Math.floor(u/3),h=u%3,w=h===c?6:1
        const k=pred[b+2+c], first=b+17+12*u, g=pred[first]
        if(errors[h]<2) {
          assert.equal(pred[b+8+u],k)
          for(let m=0;m<12;m++) assert.equal(pred[first+m],k)
        }
        if(g!==k) {
          flips+=w
          for(let z=0;z<count;z++) gaps[z]+=w*(utility(p,g,z)-utility(p,k,z))
        }
        if(blind) continue
        function add(arm,z,units) {
          const v=(utility(p,z,t)-(arm==='T'?0:1))*units
          metrics.correct[arm]+=(z===t)*units
          metrics.fixes[arm]+=(z===t&&p!==t)*units
          metrics.harms[arm]+=(z!==t&&p===t)*units
          metrics.changes[arm]+=(z!==p)*units
          metrics.value[arm]+=v
          algorithms[a][arm]+=v
          const bucket=c===h?stay:change
          bucket[arm]+=v
        }
        add('G',g,12*w)
        add('K',k,12*w)
        add('Q',pred[b+8+u],12*w)
        add('W',pred[b+5+c],12*w)
        add('T',pred[b+1],12*w)
        for(let m=0;m<12;m++) add('M',pred[first+m],w)
      }
    }
    low+=Math.min(...gaps)
    high+=Math.max(...gaps)
  }
  assert.deepEqual({low,high,flips,scale:96*n},limits[name])
  if(!blind) {
    assert.deepEqual({n,initial,metrics,algorithms,stay,switch:change},scores.tasks[name])
    for(const k of keys.slice(1)) effects[k].push((metrics.value.G-metrics.value[k])/(1152*n))
  }
  head+=n*500
  target+=n
}
assert.equal(head,pred.length)
assert.equal(target,28978)
console.log('Enumerated all admissible query classes and matched 23 exact intervals')
if(blind) process.exit(0)
const bin=[1],tests={}
for(let i=1;i<=23;i++) bin.push(bin[i-1]*(24-i)/i)
for(const [k,v] of Object.entries(effects)) {
  const above10=v.filter(d=>d>10).length
  tests[k]={above10,p:sum(bin.slice(above10))/2**23,positive:v.filter(d=>d>0).length,
    negative:v.filter(d=>d<0).length}
  assert.ok(Math.abs(sum(v)/23-scores.tests[k].mean)<1e-10)
  assert.ok(Math.abs((sum(v)-Math.max(...v))/22-scores.tests[k].minLeaveOne)<1e-10)
}
let level=0
for(const [i,k] of keys.slice(2).sort((a,b)=>tests[a].p-tests[b].p).entries())
  tests[k].holm=level=Math.min(1,Math.max(level,(4-i)*tests[k].p))
for(const [k,t] of Object.entries(tests)) {
  const {mean,minLeaveOne,interval,...rest}=scores.tests[k]
  t.met=mean>10&&minLeaveOne>0&&(t.holm??t.p)<=.05
  assert.deepEqual(t,rest)
}
console.log('All per-task metrics, algorithm effects, regimes, tests and Holm decisions verified')
