// Direct-copy reproduction from the disjoint prepared arrays and TRAIN classes.
// No TEST labels or Python classifier imports. Historic plans checked before reading q.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
const read=k=>readFileSync(new URL(k,import.meta.url))
const load=k=>gunzipSync(read(k+'.gz'))
const sha=b=>createHash('sha256').update(b).digest('hex')
const list=(n,f)=>Array.from({length:n},(_,j)=>f(j))
const order=cost=>list(cost.length,j=>j).sort((a,b)=>cost[a]-cost[b]||a-b)
const meta=JSON.parse(read('inputs.json')).meta
const packets=JSON.parse(load('messages')),plans=JSON.parse(load('plans')),extra=JSON.parse(load('diagnostic'))
const pred=load('pred'),votes=load('votes')
const peer=list(54,j=>42+30*Math.floor(j/18)+j%18)
const current=list(36,j=>Math.floor(j/12)*18+6+j%12)
function dist(x,z,kind=0) {
  let d=0
  for(let j=0;j<x.length;j++) {
    const v=x[j]-z[j]
    d+=kind===2?-x[j]*z[j]:kind===1?Math.abs(v):v*v
  }
  return d
}
function voting(a,metric,ids) {
  const orderIds=ids.slice().sort((j,k)=>metric[j]-metric[k]).slice(0,[1,5,7,1][a])
  const weights=orderIds.map(k=>a===2?Math.floor(1e12/(10000+metric[k])):1)
  return {ids:orderIds,predict(y){
    const total=Array(12).fill(0)
    orderIds.forEach((v,j)=>{total[y[v]]+=weights[j]})
    const peak=Math.max(...total)
    return y[orderIds.find(k=>total[y[k]]===peak)]
  }}
}
function array(name,spec,k) {
  const buf=readFileSync('.work/study56/'+name+'.'+k)
  assert.equal(sha(buf),spec.hashes[k])
  if(k==='y') return Array.from(buf)
  return list(buf.length/(2*spec.cols),i=>list(spec.cols,j=>buf.readInt16LE(2*(i*spec.cols+j))))
}
let pos=0,mass=0,checks=0
const initial=list(12,j=>j)
for(const mode of ['p','q']) for(const [name,spec] of Object.entries(meta)) {
  const features=array(name,spec,'x'),labels=array(name,spec,'y'),demand=array(name,spec,mode)
  for(let i=0;i<48;i++) {
    const x=features.slice(i*120,(i+1)*120)
    const y=labels.slice(i*120,(i+1)*120)
    const claims=peer.map((id,k)=>{
      const s=Math.floor(k/18),offset=(s+1)*30
      const best=order(x.slice(offset,offset+12).map(z=>dist(x[id],z,s)))[0]
      const guess=y[offset+best]
      assert.deepEqual(packets[name][i][s][k%18],[guess,y[id]])
      return guess
    })
    const queries=demand.slice(i*64,(i+1)*64).map(q=>{
      const e=x.map(z=>dist(q,z)),l=x.map(z=>dist(q,z,1))
      const near=order(peer.map(j=>e[j])).slice(0,6).map(t=>peer[t])
      const own=order(e.slice(12,30)).slice(0,6).map(j=>12+j)
      return {near,own,e,l}
    })
    for(let a=0;a<4;a++) {
      const record=plans[name][i][a]
      const local=current.map(k=>{
        const costs=x.slice(0,12).map(row=>dist(row,x[peer[k]],Number(a===3)))
        return voting(a,costs,initial).predict(y)
      })
      assert.deepEqual(local,record.local)
      const voters=queries.map(q=>voting(a,a===3?q.l:q.e,initial.concat(q.near)))
      if(mode==='p') assert.deepEqual(record.hits,current.map(k=>queries.filter(q=>q.near.includes(peer[k])).length))
      const columns=Array(21)
      columns[2]=y
      for(let c=0;c<3;c++) {
        const view=y.slice()
        for(const k of current.slice(c*12,(c+1)*12)) view[peer[k]]=claims[k]
        const original=voters.map(v=>v.predict(view))
        const impact=current.map((k,j)=>{
          const modified=view.slice()
          modified[peer[k]]=local[j]
          if(view[peer[k]]!==local[j]) checks+=64
          return voters.filter((v,t)=>v.ids.includes(peer[k])&&v.predict(modified)!==original[t]).length
        })
        const info=record.choices[c],aux=extra[name][i][a][c]
        assert.deepEqual(impact,mode==='p'?info.impact:aux.impact)
        if(mode==='p') continue
        columns[3+c]=view
        for(const [key,start] of Object.entries({D:6,B:9,R:12,I:15,X:18})) {
          const next=view.slice()
          for(const j of (key==='X'?aux.chosen:info.requests[key])) next[peer[current[j]]]=y[peer[current[j]]]
          columns[start+c]=next
        }
      }
      if(mode==='p') continue
      for(const [j,q] of queries.entries()) {
        const metric=a===3?q.l:q.e
        assert.equal(voting(a,metric,initial).predict(y),pred[pos++])
        assert.equal(voting(a,metric,initial.concat(q.own)).predict(y),pred[pos++])
        for(let r=2;r<21;r++) assert.equal(voters[j].predict(columns[r]),pred[pos++])
        for(let c=0;c<3;c++) {
          const differing=voters[j].ids.filter(k=>columns[6+c][k]!==columns[15+c][k])
          assert.equal(differing.length,votes[mass++])
        }
      }
    }
  }
  console.log('Matched all '+name+' '+(mode==='p'?'probe scores':'query diagnostics and predictions'))
}
assert.equal(pos,pred.length)
assert.equal(mass,votes.length)
console.log(pos,'frozen answers,',checks,'single-label counterfactual evaluations')
