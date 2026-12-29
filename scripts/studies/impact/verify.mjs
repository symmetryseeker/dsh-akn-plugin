// Reconstruct every routing choice from its visible inputs, enumerate feasible
// truths per query and optionally check the entire released score table.
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

const read=k=>readFileSync(new URL(k,import.meta.url))
const json=k=>JSON.parse(read(k))
const load=k=>gunzipSync(read(k+'.gz'))
const sha=b=>createHash('sha256').update(b).digest('hex')
const blind=process.argv.includes('--blind')
const list=(n,f)=>Array.from({length:n},(_,i)=>f(i))
const sum=arr=>arr.reduce((x,y)=>x+y,0)
const inputs=json('inputs.json'),lock=json('lock.json'),limits=json('limits.json')
for(const [k,v] of Object.entries(lock)) assert.equal(sha(read(k)),v)
assert.equal(sha(load('messages')),json('exchange.json').readback)
const messages=JSON.parse(load('messages')),plans=JSON.parse(load('plans'))
const extra=JSON.parse(load('diagnostic')),pred=load('pred'),votes=load('votes')
const y=blind?null:load('labels'),results=blind?null:json('results.json')
if(y) assert.equal(sha(y),inputs.truth)
const utility=(p,z,t)=>z===p?0:z===t?990:t===p?-1510:-10
const cols={I:15,D:6,B:9,R:12,K:3,T:1,X:18,F:2}
const keys=Object.keys(cols)
const zeros=()=>Object.fromEntries(keys.map(k=>[k,0]))
const tests=[]
let pos=0,target=0
for(const [name,meta] of Object.entries(inputs.meta)) {
  const algorithms=list(4,zeros),pools=[],voteDelta=[0,0,0]
  const metrics=Object.fromEntries(['value','correct','fixes','harms','changes','peers'].map(k=>[k,zeros()]))
  let initial=0
  for(let i=0;i<48;i++) {
    const packet=messages[name][i],pool=zeros()
    const fixed={I:0,D:0,B:0,R:0,X:0}
    let simulations=0,low=0,high=0
    const mass=[0,0,0],changed=[0,0,0]
    for(let a=0;a<4;a++) for(let c=0;c<3;c++) {
      const record=plans[name][i][a], item=record.choices[c],diag=extra[name][i][a][c]
      const view=packet.flatMap((rows,s)=>rows.slice(6).map(pair=>pair[Number(c!==s)]))
      const miss=j=>Number(view[j]!==packet[Math.floor(j/12)][6+j%12][1])
      const conflict=j=>view[j]!==record.local[j]
      simulations+=view.filter((_,j)=>conflict(j)).length
      for(const k of Object.keys(fixed)) {
        const rank=k==='D'?Array(36).fill(0):k==='B'?record.hits:k==='X'?diag.impact:item.impact
        const order=list(3,s=>{
          const ids=list(12,j=>s*12+j)
          return ids.filter(conflict).sort((u,v)=>rank[v]-rank[u]||u-v).concat(ids.filter(j=>!conflict(j)))
        })
        const lead=order.map(v=>v[0])
        const bad=lead.findIndex(miss)
        const chosen=lead.concat(k==='R'||bad<0?order.map(v=>v[1]):order[bad].slice(1,4))
        assert.deepEqual(chosen,k==='X'?diag.chosen:item.requests[k])
        assert.equal(new Set(chosen).size,6)
        fixed[k]+=sum(chosen.map(miss))
      }
    }
    for(let j=0;j<64;j++) {
      const gaps=Array(meta.vocabulary.length).fill(0)
      for(let a=0;a<4;a++) {
        const q=pos+a*64+j,p=pred[q*21],t=y?.[target+j]
        initial+=Number(p===t)
        for(let c=0;c<3;c++) {
          const d=pred[q*21+6+c],z=pred[q*21+15+c]
          const bucket=Math.min(2,votes[q*3+c])
          mass[bucket]++
          if(z!==d) {
            assert.ok(bucket>0)
            changed[bucket]++
            for(let r=0;r<gaps.length;r++) gaps[r]+=utility(p,z,r)-utility(p,d,r)
          }
          if(blind) continue
          voteDelta[bucket]+=utility(p,z,t)-utility(p,d,t)
          for(const k of keys) {
            const guess=pred[q*21+cols[k]+(cols[k]<3?0:c)]
            const v=utility(p,guess,t)-Number(k!=='T')
            metrics.value[k]+=v
            metrics.correct[k]+=Number(guess===t)
            metrics.fixes[k]+=Number(guess===t&&p!==t)
            metrics.harms[k]+=Number(guess!==t&&p===t)
            metrics.changes[k]+=Number(guess!==p)
            metrics.peers[k]+=Number(k!=='T')
            algorithms[a][k]+=v
            pool[k]+=v
          }
        }
      }
      low+=Math.min(...gaps)
      high+=Math.max(...gaps)
    }
    assert.deepEqual({fixed,simulations,low,high,mass,changed},limits[name][i])
    pos+=256
    target+=64
    pools.push(pool)
  }
  if(blind) continue
  const {tests:refs,...other}=results.datasets[name]
  assert.deepEqual({initial,metrics,pools,algorithms,voteDelta},other)
  for(const k of 'DBRKT') {
    const x=pools.map(v=>v.I-v[k]), above10=x.filter(z=>z>7680).length
    const bin=[1]
    for(let j=1;j<=48;j++) bin.push(bin[j-1]*(49-j)/j)
    const {interval,...ref}=refs[k]
    const row={mean:sum(x)/(48*768),positive:x.filter(z=>z>0).length,negative:x.filter(z=>z<0).length,
      above10,p:sum(bin.slice(above10))/2**48,minLeaveOne:(sum(x)-Math.max(...x))/(47*768)}
    tests.push({k,row,ref})
  }
}
assert.equal(pred.length,pos*21)
assert.equal(votes.length,pos*3)
console.log('All two-stage plans, intervention counts, vote overlaps and attainable intervals agree')
if(blind) process.exit(0)
assert.equal(target,y.length)
const primary=tests.filter(t=>t.k==='D')
assert.equal(results.joint.p,Math.max(...primary.map(t=>t.row.p)))
assert.equal(results.joint.met,primary.every(({row:v})=>v.p<=.05&&v.minLeaveOne>0&&v.mean>10))
for(const family of [primary,tests.filter(t=>t.k!=='D')]) {
  let level=0
  for(const [i,{row,ref}] of family.sort((x,y)=>x.row.p-y.row.p).entries()) {
    row.holm=level=Math.min(1,Math.max(level,(family.length-i)*row.p))
    row.met=row.holm<=.05&&row.minLeaveOne>0&&row.mean>10
    assert.deepEqual(row,ref)
  }
}
console.log('All pool totals, algorithm margins, sign probabilities and corrected decisions agree')
