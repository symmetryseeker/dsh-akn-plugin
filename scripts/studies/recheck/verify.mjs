// Independently reconstruct requests, enumerate all hidden classes and score marginal columns.
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

const read=k=>readFileSync(new URL(k,import.meta.url))
const json=k=>JSON.parse(read(k))
const unzip=k=>gunzipSync(read(k))
const hash=b=>createHash('sha256').update(b).digest('hex')
const list=(n,f)=>Array.from({length:n},(_,j)=>f(j))
const sum=v=>v.reduce((a,b)=>a+b,0)
const blind=process.argv.includes('--blind')
const lock=json('lock.json'), inputs=json('inputs.json'), limits=json('limits.json')
for(const k of ['inputs.json','exchange.json','pred.gz','messages.gz','requests.gz','limits.json'])
  assert.equal(hash(read(k)),lock[k])
const records=unzip('messages.gz'), requests=JSON.parse(unzip('requests.gz'))
assert.equal(hash(records),json('exchange.json').readback)
const packets=JSON.parse(records), table=unzip('pred.gz')
const truth=blind?null:unzip('labels.gz'), scored=blind?null:json('results.json')
if(truth) assert.equal(hash(truth),inputs.truth)
const arms=[...'DRBHKTF']
const zero=()=>Object.fromEntries(arms.map(k=>[k,0]))
const utility=(p,z,y)=>p===z?0:z===y?990:p===y?-1510:-10
const tests=[]
let cursor=0, offset=0
for (const [name,spec] of Object.entries(inputs.meta)) {
  const algorithms=list(4,zero), stay=zero(), change=zero(), pools=[]
  const counts=Object.fromEntries(['correct','fixes','harms','changes','peers','value'].map(f=>[f,zero()]))
  let initial=0
  for(let i=0;i<64;i++) {
    const pool=zero(), packet=packets[name][i], req=requests[name][i]
    const flags=packet.map(v=>v.slice(0,6).filter(([x,t])=>x!==t).length>1)
    const fixed={D:0,R:0,B:0,H:0}
    let triggers=0,flips=0,low=0,high=0
    for(const {local,requests:plans} of req) for(let c=0;c<3;c++) {
      const delivered=packet.flatMap((rows,s)=>rows.slice(6).map(r=>r[Number(s!==c)]))
      const error=j=>Number(delivered[j]!==packet[Math.floor(j/12)][6+j%12][1])
      const priority=list(3,s=>{
        const ids=list(12,j=>12*s+j)
        return ids.filter(j=>local[j]!==delivered[j]).concat(ids.filter(j=>local[j]===delivered[j]))
      })
      const lead=priority.map(v=>v[0])
      const culprit=lead.findIndex(error)
      const R=lead.concat(priority.map(v=>v[1]))
      const D=culprit===-1?R:lead.concat(priority[culprit].slice(1,4))
      const H=flags.map((risk,h)=>risk?priority[h].slice(0,6):R)
      const B=[0,1,12,13,24,25]
      assert.deepEqual(plans[c],{D,R,H,B})
      triggers+=Number(culprit!==-1)
      for(const [arm,ids] of Object.entries({D,R,B})) fixed[arm]+=8*sum(ids.map(error))
      H.forEach((ids,h)=>{fixed.H+=(c===h?6:1)*sum(ids.map(error))})
    }
    for(let j=0;j<64;j++) {
      const gaps=Array(spec.vocabulary.length).fill(0)
      for(let a=0;a<4;a++) {
        const b=offset+24*(64*a+j), p=table[b]
        for(let c=0;c<3;c++) {
          const d=table[b+12+c], r=table[b+9+c]
          if(d!==r) {
            flips+=8
            for(let z=0;z<gaps.length;z++) gaps[z]+=8*(utility(p,d,z)-utility(p,r,z))
          }
        }
        if(blind) continue
        const y=truth[cursor+j]
        initial+=Number(y===p)
        function add(k,col,s,t) {
          const z=table[b+col], w=s+t, v=utility(p,z,y)-Number(k!=='T')
          counts.correct[k]+=w*(z===y)
          counts.fixes[k]+=w*(z===y&&p!==y)
          counts.harms[k]+=w*(p===y&&z!==y)
          counts.changes[k]+=w*(z!==p)
          counts.peers[k]+=w*(k!=='T')
          counts.value[k]+=w*v
          algorithms[a][k]+=w*v
          pool[k]+=w*v
          stay[k]+=s*v
          change[k]+=t*v
        }
        add('T',1,18,6)
        add('F',2,18,6)
        for(let c=0;c<3;c++) {
          add('K',3+c,6,2)
          add('B',6+c,6,2)
          add('R',9+c,6,2)
          add('D',12+c,6,2)
          for(let h=0;h<3;h++) add('H',15+3*c+h,h===c?6:0,h===c?0:1)
        }
      }
      low+=Math.min(...gaps)
      high+=Math.max(...gaps)
    }
    assert.deepEqual({triggers,flips,fixed,low,high},limits[name][i])
    pools.push(pool)
    cursor+=64
    offset+=6144
  }
  if(blind) continue
  const {tests:expected,...other}=scored.panels[name]
  assert.deepEqual({pools,initial,stay,switch:change,algorithms,counts},other)
  for(const k of 'RBHKT') {
    const xs=pools.map(v=>v.D-v[k]),above10=xs.filter(x=>x>61440).length
    let ways=1,tail=0
    for(let x=0;x<=64;x++) {
      if(x>=above10) tail+=ways
      ways=ways*(64-x)/(x+1)
    }
    const {interval,...ref}=expected[k]
    const row={mean:sum(xs)/(64*6144),above10,positive:xs.filter(x=>x>0).length,
      negative:xs.filter(x=>x<0).length,minLeaveOne:(sum(xs)-Math.max(...xs))/(63*6144),
      p:tail/2**64}
    tests.push({k,row,ref})
  }
}
assert.equal(offset,table.length)
console.log('Verified every request, correction count and attainable interval for 192 pools')
if(blind) process.exit(0)
assert.equal(cursor,truth.length)
const main=tests.filter(t=>t.k==='R')
assert.equal(scored.joint.met,main.every(({row:v})=>v.p<=.05&&v.mean>10&&v.minLeaveOne>0))
assert.ok(Math.abs(scored.joint.p-Math.max(...main.map(t=>t.row.p)))<1e-12)
for(const family of [main,tests.filter(t=>t.k!=='R')]) {
  let level=0
  for(const [i,{row,ref}] of family.sort((a,b)=>a.row.p-b.row.p).entries()) {
    row.holm=level=Math.min(1,Math.max(level,row.p*(family.length-i)))
    row.met=row.holm<=.05&&row.mean>10&&row.minLeaveOne>0
    for(const k of ['holm','p']) {
      assert.ok(Math.abs(row[k]-ref[k])<1e-12)
      delete row[k]
      delete ref[k]
    }
    assert.deepEqual(row,ref)
  }
}
console.log('Verified aggregate counts, regimes, pool effects, conjunction and both Holm families')
