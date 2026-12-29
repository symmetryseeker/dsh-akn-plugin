// Derive marginal weights on the 15 frozen columns without Python's scoring loop.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'

const read = name=>readFileSync(new URL(name,import.meta.url))
const sha = data=>createHash('sha256').update(data).digest('hex')
const zipped = name=>gunzipSync(read(name))
const json = name=>JSON.parse(read(name))
const list = (n,f)=>Array.from({length:n},(_,i)=>f(i))
const sum = v=>v.reduce((x,y)=>x+y,0)
const keys=[...'GKMTCU']
const empty=()=>Object.fromEntries(keys.map(k=>[k,0]))
const lock=json('lock.json')
for (const k of ['pred.gz','audit.gz','messages.gz','inputs.json','exchange.json','routes.json'])
  assert.equal(sha(read(k)),lock[k])
const routes=json('routes.json'), meta=json('inputs.json')
const messages=zipped('messages.gz'), audit=zipped('audit.gz'), pred=zipped('pred.gz')
assert.equal(sha(messages),json('exchange.json').verified)
assert.equal(messages.length,4320)
assert.equal(audit.length,6480)
assert.equal(pred.length,93540)

function weights(pool,a,stay) {
  const bins=Object.fromEntries(keys.map(k=>[k,Array(15).fill(0)]))
  const weight=stay?18:6  // per current source, marginal over prior sources
  bins.T[1]=bins.C[2]=weight*3
  const active=routes[pool].gate
  for (let c=0;c<3;c++) {
    const all=3+4*c, excluded=all+1
    bins.K[all]=weight
    bins.U[excluded+routes[pool].drops[a][c]]=weight
    const allowed=stay?[c]:[(c+1)%3,(c+2)%3]
    for (const s of allowed) if (active[s]) bins.G[excluded+s]=weight/allowed.length
    const mass=sum(allowed.map(s=>active[s]))*weight/allowed.length
    bins.G[all]=bins.M[all]=weight-mass
    for (let j=0;j<3;j++) bins.M[excluded+j]=mass/3
  }
  for (const vector of Object.values(bins)) {
    assert.equal(sum(vector),3*weight)
    assert.ok(vector.every(x=>Number.isInteger(x)&&x>=0))
  }
  return bins
}

for (let i=0;i<30;i++) {
  const pair=(s,j)=>messages.subarray(144*i+48*s+2*j,144*i+48*s+2*j+2)
  const errors=list(3,s=>sum(list(6,j=>Number(pair(s,j)[0]!==pair(s,j)[1]))))
  const drops=list(4,a=>list(3,c=>{
    const d=list(3,s=>sum(list(18,j=>Number(pair(s,j+6)[Number(c!==s)]!==audit[216*i+54*a+18*s+j]))))
    return d.indexOf(Math.max(...d))
  }))
  assert.deepEqual(routes[i],{errors,gate:errors.map(e=>Number(e>1)),drops})
}
console.log('All previous-window gates and receiver decisions match')
if (process.argv.includes('--blind')) process.exit(0)
const y=zipped('labels.gz')
assert.equal(sha(y),meta.target)
const common=2652
const pools=list(30,empty), algorithms=list(4,empty), stay=empty(), change=empty()
const overall=Object.fromEntries(keys.map(k=>[k,{correct:0,fixes:0,harms:0,changes:0,peers:0,value:0}]))
let initial=0,start=0,offset=0
for (const [i,n] of meta.counts.entries()) {
  const w=common/n
  for (let a=0;a<4;a++) {
    const yes=weights(i,a,true), no=weights(i,a,false)
    for (let j=0;j<n;j++) {
      const target=y[start+j], p=pred[offset]
      initial+=w*(p===target)
      for (let col=1;col<15;col++) {
        const z=pred[offset+col], peer=Number(col!==1)
        const v=(z===p?0:z===target?990:p===target?-1510:-10)-peer
        for (const k of keys) {
          const b=yes[k][col], c=no[k][col], mass=b+c
          if (!mass) continue
          const t=overall[k]
          t.correct+=w*mass*(z===target)
          t.changes+=w*mass*(z!==p)
          t.fixes+=w*mass*(z===target&&p!==target)
          t.harms+=w*mass*(p===target&&z!==target)
          t.peers+=w*mass*peer
          t.value+=w*mass*v
          algorithms[a][k]+=w*mass*v
          pools[i][k]+=mass*v
          stay[k]+=b*w*v
          change[k]+=c*w*v
        }
      }
      offset+=15
    }
  }
  start+=n
}
assert.equal(offset,pred.length)
assert.equal(start,y.length)
const expected=json('results.json')
for (const [k,v] of Object.entries({common,initial,pools,overall,algorithms,stay,switch:change}))
  assert.deepEqual(v,expected[k])
const tests={}
for (const k of keys.slice(1)) {
  const x=pools.map((p,i)=>(p.G-p[k])*(common/meta.counts[i]))
  const unit=common*4*72
  const above10=x.filter(v=>v>10*unit).length
  const bin=[1]
  for (let j=1;j<=30;j++) bin.push(bin[j-1]*(31-j)/j)
  tests[k]={mean:sum(x)/(30*unit),above10,negative:x.filter(v=>v<0).length,
    positive:x.filter(v=>v>0).length,minLeaveOne:(sum(x)-Math.max(...x))/(29*unit),
    p:sum(bin.slice(above10))/2**30}
}
let level=0
for (const [i,k] of keys.slice(2).sort((a,b)=>tests[a].p-tests[b].p).entries())
  tests[k].holm=level=Math.min(1,Math.max(level,(4-i)*tests[k].p))
for (const [k,r] of Object.entries(tests)) {
  r.met=r.mean>10 && r.minLeaveOne>0 && (r.holm??r.p)<=.05
  const {interval,...rest}=expected.tests[k]
  assert.deepEqual(r,rest)
}
console.log('Rebuilt marginal weights, both regimes, all pools and corrected sign tests')
