// Check the intervention ledger, common-label bounds, utilities and decisions.
// The Python bootstrap is checked separately from its committed seed.
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {list,input,sum} from './arrays.mjs'

const read=k=>readFileSync(new URL(k,import.meta.url))
const json=k=>JSON.parse(read(k+'.json')),load=k=>gunzipSync(read(k+'.gz'))
const sha=b=>createHash('sha256').update(b).digest('hex')
const blind=process.argv.includes('--blind')
for(const [k,v] of Object.entries(json('lock')))assert.equal(sha(read(k)),v)
const packets=JSON.parse(load('messages')),plans=JSON.parse(load('plans'))
const pred=load('pred'),limits=json('limits')
const truth=blind?null:load('labels'),results=blind?null:json('results')
if(truth)assert.equal(sha(truth),input.truth)
const columns={P:0,T:1,F:2,K:3,D:6,B:9,V:12,I:15}
const keys=Object.keys(columns),empty=()=>Object.fromEntries(keys.map(k=>[k,0]))
const value=(p,z,t)=>z===p?0:z===t?990:p===t?-1510:-10
const tests=[]
let pos=0,target=0
for(const [name,spec] of Object.entries(input.meta)){
  const algorithms=list(4,empty),pools=[]
  const metrics=Object.fromEntries(['correct','fixes','harms','changes','peers','value'].map(k=>[k,empty()]))
  for(let i=0;i<48;i++){
    const pool=empty(),packet=packets[name][i]
    const fixed={I:0,B:0,V:0,D:0},counts=[0,0,0,0],changes=[0,0,0,0]
    let low=0,high=0
    for(let a=0;a<4;a++)for(let c=0;c<3;c++){
      const rec=plans[name][i][a],item=rec.choices[c]
      const view=packet.flatMap((rows,s)=>rows.slice(6).map(v=>v[Number(c!==s)]))
      const conflict=j=>view[j]!==rec.local[j]
      const bad=j=>Number(view[j]!==packet[Math.floor(j/12)][6+j%12][1])
      for(let j=0;j<36;j++){
        const h=rec.hits[j],v=rec.votes[j],u=item.impact[j]
        assert.ok(u>=0&&u<=v&&v<=h&&h<=64)
        if(conflict(j)){
          if(a===0||a===3)assert.equal(v,u)
          counts[0]++
          counts[1]+=h
          counts[2]+=v
          counts[3]+=u
        }else assert.equal(u,0)
      }
      for(const [k,w] of Object.entries({D:Array(36).fill(0),I:item.impact,B:rec.hits,V:rec.votes})){
        const priority=j=>conflict(j)?1+w[j]:0
        const ranking=list(3,s=>list(12,j=>12*s+j).sort((u,v)=>priority(v)-priority(u)||u-v))
        const first=ranking.map(r=>r[0]),error=first.findIndex(bad)
        const ask=first.concat(error<0?ranking.map(r=>r[1]):ranking[error].slice(1,4))
        assert.deepEqual(ask,item.requests[k])
        assert.equal(new Set(ask).size,6)
        fixed[k]+=sum(ask.map(bad))
      }
    }
    for(let j=0;j<64;j++){
      const gaps=Array(spec.vocabulary.length).fill(0)
      for(let a=0;a<4;a++){
        const q=pos+18*(64*a+j),p=pred[q],t=truth?.[target+j]
        for(let c=0;c<3;c++){
          const z=pred[q+15+c],r=pred[q+9+c]
          if(a===0||a===3)assert.equal(z,pred[q+12+c])
          if(z!==r)changes[a]++
          for(let y=0;y<gaps.length;y++)gaps[y]+=value(p,z,y)-value(p,r,y)
          if(blind)continue
          for(const [k,col] of Object.entries(columns)){
            const answer=pred[q+col+(col>=3?c:0)]
            const peer=Number(k!=='P'&&k!=='T'),u=value(p,answer,t)-peer
            metrics.correct[k]+=Number(answer===t)
            metrics.fixes[k]+=Number(answer===t&&p!==t)
            metrics.harms[k]+=Number(answer!==t&&p===t)
            metrics.changes[k]+=Number(answer!==p)
            metrics.peers[k]+=peer
            metrics.value[k]+=u
            algorithms[a][k]+=u
            pool[k]+=u
          }
        }
      }
      low+=Math.min(...gaps)
      high+=Math.max(...gaps)
    }
    assert.deepEqual({fixed,counts,changes,low,high},limits[name][i])
    pos+=4*64*18
    target+=64
    pools.push(pool)
  }
  if(blind)continue
  const {tests:refs,...other}=results.datasets[name]
  assert.deepEqual({metrics,algorithms,pools},other)
  for(const k of 'BVDKT'){
    const x=pools.map(p=>p.I-p[k]),above10=x.filter(v=>v>7680).length
    const coeff=[1]
    for(let j=1;j<=48;j++)coeff.push(coeff[j-1]*(49-j)/j)
    const row={mean:sum(x)/(48*768),positive:x.filter(z=>z>0).length,negative:x.filter(z=>z<0).length,
      above10,p:sum(coeff.slice(above10))/2**48,minLeaveOne:(sum(x)-Math.max(...x))/(47*768)}
    const {interval,...ref}=refs[k]
    tests.push({k,row,ref})
  }
}
assert.equal(pos,pred.length)
console.log('Validated the intervention ledger, 1NN identities and common-label limits')
if(blind)process.exit(0)
assert.equal(truth.length,target)
const primary=tests.filter(t=>t.k==='B')
assert.equal(results.joint.p,Math.max(...primary.map(t=>t.row.p)))
assert.equal(results.joint.met,primary.every(({row:v})=>v.p<=.05&&v.mean>10&&v.minLeaveOne>0))
for(const family of [primary,tests.filter(t=>t.k!=='B')]){
  let level=0
  for(const [i,{row,ref}] of family.sort((a,b)=>a.row.p-b.row.p).entries()){
    level=Math.min(1,Math.max(level,(family.length-i)*row.p))
    row.holm=level
    row.met=level<=.05&&row.mean>10&&row.minLeaveOne>0
    assert.deepEqual(row,ref)
  }
}
console.log('Matched every pooled score, algorithm total, sign test and corrected decision')
