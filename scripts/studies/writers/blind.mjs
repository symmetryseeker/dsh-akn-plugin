// Independent reader, feature map, donor construction and prediction code. No access to test labels.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
const load=name=>readFileSync(new URL(name,import.meta.url))
const meta=JSON.parse(load('inputs.json')), lock=JSON.parse(load('lock.json'))
const exchange=JSON.parse(load('exchange.json'))
const sha=data=>createHash('sha256').update(data).digest('hex')
const checked=(file,hash)=>{
  const buf=readFileSync('.work/study48/'+file+'.bin')
  assert.equal(sha(buf),hash)
  return buf
}
const train=checked('train',meta.trainSHA256), q=checked('query',meta.querySHA256)
const reviewed=checked('readback',exchange.verified)
const frozen=gunzipSync(load('predictions.gz'))
assert.equal(sha(frozen),lock.predictionsSHA256)
function vector(data,start) {
  const result=new Uint16Array(196)
  for(let i=0;i<784;i++) result[Math.floor(i/56)*14+Math.floor((i%28)/2)]+=data[i+start]
  return result
}
const item=j=>{
  const y=train[785*j+784]
  if(j%64>=32) assert.equal(y,reviewed[Math.floor(j/64)*32+(j%64)-32])
  return {x:vector(train,785*j),y}
}
function dist(x,t,city=false) {
  let sum=0
  for(let j=0;j<196;j++) {
    const d=t[j]-x[j]
    sum+=city ? Math.abs(d) : d*d
  }
  return sum
}
function nearest(data,x,city=false) {
  let min=Infinity,label
  for(const ex of data) {
    const cost=dist(x,ex.x,city)
    if(cost<min) {min=cost;label=ex.y}
  }
  return label
}
function classify(set,node) {
  if(node===0) {
    const groups=new Map()
    for(const {x,y} of set) {
      if(!groups.has(y)) groups.set(y,[])
      groups.get(y).push(x)
    }
    const means=[...groups.keys()].sort((a,b)=>a-b).map(y=>{
      const rows=groups.get(y)
      const x=Uint16Array.from(rows[0],(_,i)=>Math.round(rows.reduce((s,t)=>s+t[i],0)/rows.length))
      return {x,y}
    })
    return z=>nearest(means,z)
  }
  if(node===3) return z=>nearest(set,z,true)
  return z=>{
    const costs=set.map(a=>dist(a.x,z))
    const ids=Array.from(set.keys()).sort((i,j)=>costs[i]-costs[j] || i-j).slice(0,node===1 ? 5 : 7)
    const totals=new Map()
    for(const j of ids) {
      const y=set[j].y
      const v=node===1 ? 1 : Math.floor(1e12/(10000+costs[j]))
      totals.set(y,(totals.get(y)??0)+v)
    }
    let best=-1,out
    for(const [label,sum] of totals) if(sum>best) {best=sum;out=label}
    return out
  }
}
const coverage=Array(6).fill(0)
let pos=0, start=0
for(const [group,sizes] of meta.counts.entries()) {
  const test=sizes.map(m=>Array.from({length:m},()=>vector(q,(start++)*784)))
  const novel=test.slice(4).flat()
  const blocks=Array.from({length:4},(_,i)=>Array.from({length:64},(_,j)=>item(group*256+64*i+j)))
  for(let i=0;i<4;i++) {
    const local=blocks[i].slice(0,32)
    const donors=[1,2,3].map(h=>blocks[(i+h)%4].slice(32))
    const mix=Array.from({length:32},(_,j)=>donors[j%3][Math.floor(j/3)])
    const models=[[],blocks[i].slice(32),mix,...donors].map((part,c)=>{
      const visible=local.concat(part)
      coverage[c]+=new Set(visible.map(r=>r.y)).size
      return classify(visible,i)
    })
    models.splice(1,0,z=>nearest(local,z))
    for(const z of test[i].concat(novel)) {
      for(const predict of models) {
        const y=predict(z)
        assert.equal(y,frozen[pos],'prediction byte '+pos)
        pos++
      }
    }
  }
}
assert.deepEqual(coverage,lock.classesTotal)
assert.equal(start*784,q.length)
assert.equal(pos,frozen.length)
console.log('Matched all',pos/7,'seven-way prediction records and six label coverage totals.')
