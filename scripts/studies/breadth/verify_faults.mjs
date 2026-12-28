// Independent reconstruction of all source choices, paired outcomes and random baselines.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'

const read = f=>readFileSync(new URL(f,import.meta.url))
const load = f=>JSON.parse(read(f+'.json'))
const data=load('audits'), lock=load('lock'), report=load('faults'), flow=load('flow')
const raw=gunzipSync(read('interventions.bin.gz')), keys=gunzipSync(read('targets.bin.gz'))
const sha=b=>createHash('sha256').update(b).digest('hex')
assert.equal(sha(raw),data.sha256)
assert.equal(data.study43,lock.sha256)
assert.equal(sha(keys),read('targets.sha256').toString().trim())
const sources=[0,1,2], choices=Array.from({length:8},(_,i)=>i)
const size=mask=>sources.filter(j=>mask>>j&1).length
function pass(row,j,wrong) {
  const d=row.size
  const g=row.correct[j][wrong]
  // All class counts are between 1 and 8. A common denominator of 840 is exact.
  assert.ok(d.every((v,k)=>Number.isInteger(v)&&v>0&&v<=8&&g[k]>=0&&g[k]<=v))
  return g.reduce((s,x,k)=>s+x*(840/d[k]),0)>840
}
const plus=(a,b,w)=>{for(const k in b) a[k]=(a[k]??0)+w*b[k]}
const check=(a,b)=> {
  assert.deepEqual(Object.keys(a).sort(),Object.keys(b).sort())
  for(const k in a) assert.ok(Math.abs(a[k]-b[k])<1e-7,k+' '+a[k]+' '+b[k])
}
const init=()=>[{}, {}, {}, {}]
const overall=init()
let pos=0,y=0
for(const [task,shape] of Object.entries(lock.shape)) {
  const n=shape[3],groups=init()
  const entries=data.audit[task]
  assert.equal(entries.length,16)
  for(const row of entries) {
    assert.equal(row.size.reduce((a,b)=>a+b)*4,flow[task].historyPerRound)
    for(const wrong of choices) {
      const count=size(wrong)
      const gate=sources.reduce((bits,j)=>bits+(pass(row,j,wrong>>j&1)<<j),0)
      const keep=size(gate)
      const similar=choices.filter(m=>size(m)===keep)
      const res={kept:keep,P_acc:0}
      if(count) res.faultPass=size(gate&wrong)/count
      if(count<3) res.cleanPass=size(gate&~wrong)/(3-count)
      const offset=m=>pos+n*sources.reduce((a,j)=>3*a+((m>>j&1)*(1+(wrong>>j&1))),0)
      const record=(name,m,b,fee,weight)=>{
        let g=0,l=0,f=0,t=0
        const i=offset(m),h=offset(b)
        for(let q=0;q<n;q++) {
          const better=raw[i+q]===keys[y+q], base=raw[h+q]===keys[y+q]
          g+=better&&!base
          l+=!better&&base
          f+=raw[i+q]!==raw[h+q]
          t+=better
        }
        const a={}
        for(const [k,v] of Object.entries({acc:100*t/n,gain:1000*g/n,loss:1000*l/n,
          changed:1000*f/n,V:(1000*g-1500*l-10*f)/n-fee})) a[name+'_'+k]=v
        plus(res,a,weight)
      }
      for(let j=0;j<n;j++) res.P_acc+=Number(raw[pos+j]===keys[y+j])*100/n
      record('gate',gate,0,1,1)
      record('all',7,0,1,1)
      record('gateVsAll',gate,7,0,1)
      for(const m of similar) {
        record('random',m,0,1,1/similar.length)
        record('gateVsRandom',gate,m,0,1/similar.length)
      }
      plus(groups[count],res,1/(16*([1,3,3,1][count])))
    }
    pos+=n*27
  }
  y+=n
  groups.forEach((r,j)=>{check(r,report.tasks[task][j]);plus(overall[j],r,1/8)})
}
overall.forEach((r,j)=>check(r,report.overall[j]))
assert.equal(pos,raw.length)
assert.equal(y,keys.length)
console.log('Verified '+pos+' decisions, 27 peer states, 8 fault placements and all matched subsets.')
