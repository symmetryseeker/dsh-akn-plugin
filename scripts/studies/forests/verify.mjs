// Recover both the matched-exposure placebo and the oracle from independent rotations.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
const read = name=>readFileSync(new URL(name,import.meta.url))
const sha = s=>createHash('sha256').update(s).digest('hex')
const json = name=>JSON.parse(read(name))
const list = (n,f)=>Array.from({length:n},(_,i)=>f(i))
const sum = a=>a.reduce((x,y)=>x+y,0)
const lock = json('lock.json')
for (const name of ['inputs.json','exchange.json','nearest.gz','pred.gz'])
  assert.equal(sha(read(name)),lock[name])
const pred=gunzipSync(read('pred.gz')), nearest=gunzipSync(read('nearest.gz'))
const labels=gunzipSync(read('labels.gz'))
assert.equal(sha(labels),json('inputs.json').targetSHA256)
assert.equal(labels.length,16384)
assert.equal(pred.length,458752)
assert.equal(nearest.length,98304)
const names=['D','O','B','T','S','K']
const zero=()=>Object.fromEntries(names.map(name=>[name,0]))
const totals=Object.fromEntries(names.map(k=>[k,{correct:0,fixes:0,harms:0,changes:0,peers:0,value:0}]))
const algorithms=list(4,zero), home=zero(), away=zero(), pools=list(32,zero), oracle=[]
let initial=0
for (let i=0;i<32;i++) {
  const order=list(4,s=>({s,k:sha('aen52/assign/'+i+'/'+s)})).sort((a,b)=>a.k<b.k?-1:1)
  for (const [a,{s}] of order.entries()) {
    const events=list(512,j=>{
      const q=512*i+j, pos=7*(2048*i+a*512+j)
      const p=pred[pos], y=labels[q], region=Math.floor(j/128)
      const candidates=nearest.subarray(6*q,6*q+6)
      assert.equal(new Set(candidates).size,6)
      initial+=Number(p===y)
      const arms=list(6,t=>{
        const peer=Number(t===5 ? candidates.some(k=>Math.floor(k/6)!==s) : t!==s)
        const z=pred[pos+1+t]
        const value=(z===p ? 0 : z===y ? 990 : p===y ? -1510 : -10)-peer
        return {z,peer,value}
      })
      return {p,y,region,arms}
    })
    const scores=list(5,t=>sum(events.map(e=>e.arms[t].value)))
    const o=scores.indexOf(Math.max(...scores))
    oracle.push(o)
    const used=list(4,()=>[0,0,0,0])
    for (const {p,y,region,arms} of events) {
      const shifts=list(4,k=>(region+k)%4)
      shifts.forEach((t,k)=>used[k][t]++)
      const choices={D:[region],O:[o],B:shifts,T:[s],S:[4],K:[5]}
      for (const [key,options] of Object.entries(choices)) {
        for (const t of options) {
          const {z,peer,value}=arms[t], w=1/options.length
          const row=totals[key]
          row.correct+=w*(z===y)
          row.fixes+=w*(z===y&&p!==y)
          row.harms+=w*(z!==y&&p===y)
          row.changes+=w*(z!==p)
          row.peers+=w*peer
          row.value+=w*value
          algorithms[a][key]+=w*value
          pools[i][key]+=w*value
          const section=region===s?home:away
          section[key]+=w*value
        }
      }
    }
    for (const exposure of used) assert.deepEqual(exposure,[128,128,128,128])
  }
}
const result=json('results.json')
for (const [k,v] of Object.entries({initial,totals,algorithms,home,away,oracle,pools}))
  assert.deepEqual(v,result[k])
const tests={}
for (const key of names.slice(1)) {
  const x=pools.map(r=>r.D-r[key])
  const above10=x.filter(v=>v>20480).length
  let ways=1, count=0
  for (let k=0;k<=32;k++) {
    if (k>=above10) count+=ways
    ways=ways*(32-k)/(k+1)
  }
  tests[key]={above10,positive:x.filter(v=>v>0).length,negative:x.filter(v=>v<0).length,
    minLeaveOne:(sum(x)-Math.max(...x))/(31*2048),p:count/2**32,mean:sum(x)/65536}
}
let level=0
for (const [i,key] of names.slice(2).sort((a,b)=>tests[a].p-tests[b].p).entries())
  tests[key].holm=level=Math.min(1,Math.max(level,(4-i)*tests[key].p))
for (const [key,row] of Object.entries(tests)) {
  row.met=row.mean>10 && row.minLeaveOne>0 && (row.holm??row.p)<=.05
  const {interval,...rest}=result.tests[key]
  assert.deepEqual(row,rest)
}
console.log('Verified every oracle choice, rotation exposure, aggregate, sign tail and Holm decision')
