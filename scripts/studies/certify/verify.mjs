// Independent replay using per-mask payoffs against both fixed alternatives.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
const load=f=>readFileSync(new URL(f,import.meta.url))
const raw=gunzipSync(load('../streams/cal.gz'))
assert.equal(createHash('sha256').update(raw).digest('hex'),JSON.parse(load('../streams/lock.json')).cal)
const trace=JSON.parse(load('trace.json')), ref=JSON.parse(load('summary.json'))
const limit=1600
function profit(p,y,z) { return z===p?0:y===z?990:y===p?-1510:-10 }
function game(L,U) {
  let lo=-Infinity,hi=-Infinity,witness
  for(let m=0;m<32;m++) {
    let worstT=0,worstS=0,bestT=0,bestS=0
    for(let i=0;i<5;i++) {
      if(m>>i&1) { worstT+=L[i]; bestT+=U[i] }
      else { worstS-=U[i]; bestS-=L[i] }
    }
    const v=Math.min(worstT,worstS)
    if(v>lo) {lo=v;witness=m}
    hi=Math.max(hi,Math.min(bestT,bestS))
  }
  return [lo,hi,witness]
}
function less(a,b) {
  for(let i=0;i<a.length;i++) if(a[i]!==b[i]) return a[i]<b[i]
  return false
}
function reproduce(records,policy) {
  const known=Array(160).fill(null)
  let trials=0
  const path=[]
  for(;;) {
    const l=Array(5).fill(0),u=Array(5).fill(0),types=new Map()
    for(let j=0;j<160;j++) {
      const i=j%5,v=records[j].values
      l[i]+=known[j]??v[0]
      u[i]+=known[j]??v.at(-1)
      if(known[j]===null&&v.length>1) {
        const key=[i,...v].join('/')
        if(!types.has(key)) types.set(key,j)
      }
    }
    const [low,high,mask]=game(l,u)
    if(low>limit||high<=limit) return {low,high,mask,trace:path,yes:low>limit,probes:trials,
      remaining:records.filter((x,j)=>known[j]===null&&x.values.length>1).length}
    let best,id
    for(const j of types.values()) {
      const i=j%5,v=records[j].values
      const rank=[v[0]-v.at(-1),j]
      if(policy==='A') {
        const widths=v.map(x=>{
          const a=l.slice(),b=u.slice()
          a[i]+=x-v[0];b[i]+=x-v.at(-1)
          const [worst,top]=game(a,b)
          ++trials
          return top-worst
        })
        rank.unshift(Math.max(...widths),widths.reduce((a,b)=>a+b)/widths.length)
      }
      if(!best||less(rank,best)) {best=rank;id=j}
    }
    assert.ok(id!==undefined)
    path.push(id)
    known[id]=records[id].reveal()
  }
}
const diffs=[]
let positives=0,trials=0,informative=0,w=0,a=0
for(let r=0;r<100;r++) {
  const records=Array.from({length:160},(_,j)=>{
    const pos=640*r+128*(j%5)+4*Math.floor(j/5)
    const [p,t,s]=raw.subarray(pos,pos+3)
    const score=y=>profit(p,y,s)-profit(p,y,t)-1
    const values=[...new Set(Array.from({length:62},(_,y)=>score(y)))].sort((a,b)=>a-b)
    if(values.length>1) ++informative
    return {values,reveal:()=>score(raw[pos+3])}
  })
  const W=reproduce(records,'W'), A=reproduce(records,'A')
  const full=Array(5).fill(0)
  records.forEach((record,j)=>full[j%5]+=record.reveal())
  const [complete]=game(full,full)
  assert.deepEqual({W,A,complete},trace[r])
  for(const verdict of [A,W]) {
    assert.equal(verdict.yes,complete>limit)
    assert.ok(verdict.low<=complete&&verdict.high>=complete)
  }
  positives+=Number(A.yes)
  trials+=A.probes
  w+=W.trace.length; a+=A.trace.length
  diffs.push(W.trace.length-A.trace.length)
}
const avg=xs=>xs.reduce((x,y)=>x+y)/xs.length
const pools=Array.from({length:25},(_,j)=>avg(diffs.slice(4*j,4*j+4)))
assert.deepEqual(pools,ref.pools)
assert.deepEqual({A:a,W:w},ref.queries)
assert.equal(ref.positive,positives)
assert.equal(ref.negative,100-positives)
assert.equal(ref.lookahead,trials)
assert.equal(ref.informative,informative)
assert.equal(ref.saved,diffs.filter(v=>v>0).length)
assert.equal(ref.same,diffs.filter(v=>v===0).length)
assert.equal(ref.extra,diffs.filter(v=>v<0).length)
assert.equal(ref.minSaving,Math.min(...diffs))
assert.equal(ref.maxSaving,Math.max(...diffs))
assert.equal(ref.positivePools,pools.filter(v=>v>0).length)
assert.equal(ref.mean,avg(pools))
const del=pools.map((_,i)=>avg(pools.filter((v,j)=>i!==j)))
assert.deepEqual(ref.deletion,[Math.min(...del),Math.max(...del)])
const k=pools.filter(x=>x>5).length
assert.equal(k,ref.above5)
let dist=[1]
for(let i=0;i<25;i++) dist=Array.from({length:i+2},(_,j)=>((dist[j-1]||0)+(dist[j]||0))/2)
const p=dist.slice(k).reduce((x,y)=>x+y,0)
assert.equal(p,ref.p)
assert.equal(ref.passed,p<0.05&&avg(pools)>5&&Math.min(...del)>0)
console.log('Verified both query orders, first stopping times, bounds, witnesses and exact sign test.')
