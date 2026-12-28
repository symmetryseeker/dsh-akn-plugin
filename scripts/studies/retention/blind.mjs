// Independent implementation from visible records. No scoring, no target file.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'

const sha = x => createHash('sha256').update(x).digest('hex')
const artifact = file => readFileSync(new URL(file,import.meta.url))
const data = name => readFileSync('.work/study47/'+name+'.json')
const {inputs} = JSON.parse(artifact('inputs.json'))
const back = JSON.parse(data('back'))
assert.equal(sha(JSON.stringify(back)),JSON.parse(artifact('exchange.json')).readback)
const pred = gunzipSync(artifact('predictions.gz'))
assert.equal(sha(pred),JSON.parse(artifact('lock.json')).predictionSHA256)

function squared(a,b) {
  let d=0
  for(let k=0;k<a.length;k++) d+=(a[k]-b[k])**2
  return d
}
function scale(x,lo,hi) {
  if(lo===hi) return 0
  const v=(x-lo)*1000/(hi-lo), lower=Math.floor(v)
  const q=v-lower===0.5 ? (lower%2===0 ? lower : lower+1) : Math.round(v)
  return Math.max(-10000,Math.min(11000,q))
}
function classify(history,n,algo) {
  const xs=history.map(h=>h.x), ys=history.map(h=>h.y)
  if(algo===0 || algo===2) {
    const groups=Array.from({length:n},(_,i)=>xs.filter((_,j)=>ys[j]===i))
    const m=groups[0].length
    const centers=groups.map(group=>xs[0].map((_,k)=>{
      const a=group.map(x=>x[k]).sort((a,b)=>a-b)
      return algo===0 ? a.reduce((x,y)=>x+y,0) : a[Math.floor((m-1)/2)]+a[Math.floor(m/2)]
    }))
    return q=>{
      const costs=centers.map(c=>{
        let d=0
        for(let j=0;j<c.length;j++) d+=algo===0 ? (m*q[j]-c[j])**2 : Math.abs(2*q[j]-c[j])
        return d
      })
      return costs.indexOf(Math.min(...costs))
    }
  }
  return q=>{
    const votes=Array(n).fill(0)
    if(algo===1) {
      const nearest=xs.map((x,i)=>[squared(q,x),i]).sort((a,b)=>a[0]-b[0] || a[1]-b[1])
      for(const [,i] of nearest.slice(0,5)) ++votes[ys[i]]
    } else {
      xs.forEach((x,i)=>votes[ys[i]]+=Math.floor(1e12/(10000+squared(q,x))))
    }
    return votes.indexOf(Math.max(...votes))
  }
}
let cursor=0
for(const [name,spec] of Object.entries(inputs)) {
  const raw=data(name)
  assert.equal(sha(raw),spec.visible)
  const {train,query,classes,k}=JSON.parse(raw)
  const returned=[[],[],[],[]]
  for(let r=0;r<4;++r) {
    const sorted=train.map(([id,x,y])=>({id,x,y,key:sha('aen47/'+name+'/'+r+'/'+id)}))
      .sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0)
    const counts=Array(classes).fill(0)
    const chosen=sorted.filter(t=>{
      t.src=counts[t.y]%4
      return ++counts[t.y]<=4*k
    })
    for(let y=0;y<classes;y++) for(const t of chosen) if(t.y===y) returned[t.src].push([r,t.id,t.y])
    for(let i=0;i<4;i++) {
      const own=chosen.filter(t=>t.src===i)
      const low=own[0].x.map((_,j)=>Math.min(...own.map(t=>t.x[j])))
      const high=own[0].x.map((_,j)=>Math.max(...own.map(t=>t.x[j])))
      const convert=x=>x.map((v,k)=>scale(v,low[k],high[k]))
      const pool=chosen.map(t=>({...t,x:convert(t.x)}))
      const local=pool.filter(t=>t.src===i)
      const P=classify(local,classes,i), S=classify(pool,classes,i)
      for(const row of query) {
        const q=convert(row)
        let best=Infinity, label=-1
        for(const t of local) {
          const d=squared(q,t.x)
          if(d<best) {best=d;label=t.y}
        }
        for(const value of [P(q),S(q),label]) {
          assert.equal(value,pred[cursor],name+' at byte '+cursor)
          ++cursor
        }
      }
    }
  }
  assert.deepEqual(returned,back[name])
}
assert.equal(cursor,pred.length)
console.log('Independent visible-only reproduction confirmed',cursor/3,'P/S/L triples and every source allocation.')
