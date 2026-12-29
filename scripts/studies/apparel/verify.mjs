// Node-only reconstruction from frozen calibration rows, before touching the targets.
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const read = name=>readFileSync(new URL(name,import.meta.url))
const json = name=>JSON.parse(read(name))
const sha = value=>createHash('sha256').update(value).digest('hex')
const list = (n,f)=>Array.from({length:n},(_,i)=>f(i))
const sum = a=>a.reduce((x,y)=>x+y,0)
const lock = json('lock.json')
for (const k of ['cal.gz','test.gz','exchange.json','inputs.json','routes.json'])
  assert.equal(sha(read(k)),lock[k])
const cal = gunzipSync(read('cal.gz')), forecasts = gunzipSync(read('test.gz'))
const plan = json('routes.json')
assert.equal(cal.length,204800)
assert.equal(forecasts.length,96000)
assert.equal(plan.length,400)
const names = ['G','F','M','F_all','M_all','T','S']
const zero = ()=>Object.fromEntries(names.map(k=>[k,0]))
const utility = (p,z,y)=> p===z ? 0 : (z===y?990:p===y?-1510:-10)
const audit = {queries:0,informative:0,uniqueQueries:0,passed:0,transported:0,initialCorrect:0}
const masks = list(400,r=>{
  const rows = list(128,j=>{
    const k = r*512+j*4
    const [p,t,s,y] = cal.subarray(k,k+4)
    assert.equal(y,cal[(r-r%4)*512+4*j+3])
    const values = list(10,c=>utility(p,s,c)-utility(p,t,c)-1)
    const l = Math.min(...values), u = Math.max(...values)
    return {j,stream:j>>5,width:u-l,l,u,value:values[y]}
  })
  const order = rows.filter(x=>x.width).sort((a,b)=>
    b.width-a.width || (a.j%32)-(b.j%32) || a.stream-b.stream)
  const totals = key=>list(4,i=>sum(rows.slice(i*32,i*32+32).map(x=>x[key])))
  const asked = []
  for (;;) {
    const l=totals('l'), u=totals('u')
    let low=-Infinity, high=-Infinity, witness
    // Explicit comparison with each constant, using disjoint stream sets.
    for (let mask=0;mask<16;mask++) {
      let a=0, b=0, c=0, d=0
      for (let s=0;s<4;s++) {
        if (mask & (1<<s)) { a+=l[s]; c+=u[s] }
        else { b-=u[s]; d-=l[s] }
      }
      if (Math.min(a,b)>low) { low=Math.min(a,b); witness=mask }
      high=Math.max(high,Math.min(c,d))
    }
    if (low>1280 || high<=1280) {
      const mids = l.map((x,i)=>(x+u[i])/2)
      const full = totals('value')
      const fixed = v=>sum(v)>0?15:0
      const mixed = v=>sum(v.map((x,s)=>x>0?1<<s:0))
      const passed = low>1280
      assert.equal(passed,sum(full.filter(x=>x>0))-Math.max(0,sum(full))>1280)
      const masks = [passed?witness:fixed(mids),fixed(mids),mixed(mids),fixed(full),mixed(full),0,15]
      assert.deepEqual({low,high,asked,disagreements:order.length,passed,masks},plan[r])
      audit.queries+=asked.length
      audit.informative+=order.length
      audit.passed+=Number(passed)
      return masks
    }
    const next = order[asked.length]
    asked.push(next.j)
    next.l=next.u=next.value
  }
})
for (let i=0; i<400; i+=4)
  audit.uniqueQueries+=new Set(plan.slice(i,i+4).flatMap(r=>r.asked)).size
console.log('400 stopping paths, bounds and all masks verified')
if (process.argv.includes('--blind')) process.exit(0)

const labels = gunzipSync(read('labels.gz'))
assert.equal(sha(labels),json('inputs.json').targetSHA256)
assert.equal(labels.length,8000)
const expected=json('results.json')
const algorithms=list(4,zero)
const totals=Object.fromEntries(names.map(k=>[k,{correct:0,fixes:0,harms:0,changes:0,peers:0,value:0}]))
const pools=list(100,zero)
for (let r=0; r<400; r++) {
  const i=r>>2, values=zero()
  for (let j=0; j<80; j++) {
    const offset=(r*80+j)*3
    const [p,t,s]=forecasts.subarray(offset,offset+3), y=labels[i*80+j]
    audit.initialCorrect+=Number(p===y)
    for (const [k,key] of names.entries()) {
      const peer=masks[r][k]>>(Math.floor(j/20))&1
      const z=peer?s:t, score=utility(p,z,y)-peer, v=totals[key]
      v.correct+=Number(z===y)
      v.fixes+=Number(z===y&&p!==y)
      v.harms+=Number(z!==y&&p===y)
      v.changes+=Number(z!==p)
      v.peers+=peer
      v.value+=score
      values[key]+=score
      algorithms[r%4][key]+=score
      pools[i][key]+=score
    }
  }
  if (plan[r].passed && values.G-Math.max(values.S,values.T)>800) audit.transported++
}
assert.deepEqual(totals,expected.totals)
assert.deepEqual(audit,expected.audit)
assert.deepEqual(algorithms,expected.algorithms)
assert.deepEqual(pools,expected.pools)
const tails = [1n]
for (let i=1;i<=100;i++) tails.push(tails[i-1]*BigInt(101-i)/BigInt(i))
const tests={}
for (const key of names.slice(1)) {
  const x=pools.map(v=>v.G-v[key])
  const above10=x.filter(d=>d>3200).length
  const count=tails.slice(above10).reduce((a,b)=>a+b,0n)
  tests[key]={mean:sum(x)/32000,above10,positive:x.filter(d=>d>0).length,
    negative:x.filter(d=>d<0).length,p:Number(count)/2**100,
    minLeaveOne:(sum(x)-Math.max(...x))/31680}
}
let level=0
for (const [i,k] of names.slice(2).sort((a,b)=>tests[a].p-tests[b].p).entries())
  tests[k].holm=level=Math.min(1,Math.max(level,tests[k].p*(5-i)))
for (const [key,t] of Object.entries(tests)) {
  t.met=t.mean>10 && t.minLeaveOne>0 && (t.holm??t.p)<=.05
  const {interval,...rest}=expected.tests[key]
  assert.deepEqual(t,rest)
}
console.log('Every pooled utility, decision count, sign test and Holm correction verified')
