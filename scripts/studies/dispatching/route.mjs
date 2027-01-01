// The generator sees only bucketed durations. The audit receives only the
// shop projection and complete machine orders, never the dispatcher's clock.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {prepareScheduleAudit} from '../../../dist/client.js'

const root=process.argv[2]
const path=f=>join(root,f+'.json')
const load=f=>JSON.parse(readFileSync(path(f)))
const hash=f=>createHash('sha256').update(readFileSync(path(f))).digest('hex')
const sources=[0,1,2,3]
const pairs=sources.map(r=>sources.flatMap(i=>sources.filter(j=>i<j&&i!==r&&j!==r).map(j=>[i,j])))
const id=c=>4*c.source+c.attempt

function generate({name,routes,times},rule,attempt){
  const n=routes.length, m=routes[0].length
  const job=new Int32Array(n), ready=new Int32Array(m), step=new Int32Array(n)
  const work=times.map(row=>row.reduce((a,b)=>a+b,0))
  const order=Array.from({length:m},()=>[])
  let state=createHash('sha256').update('aen97/v1/'+name+'/'+attempt).digest().readUInt32BE(0)
  for(let left=n*m;left>0;left--){
    let first=Infinity, machine=-1
    for(let j=0;j<n;j++){
      const k=step[j]
      if(k===m) continue
      const a=routes[j][k]
      const finish=Math.max(job[j],ready[a])+times[j][k]
      if(finish<first){first=finish; machine=a}
    }
    const choices=[]
    for(let j=0;j<n;j++){
      const k=step[j]
      if(k===m || routes[j][k]!==machine) continue
      const start=Math.max(job[j],ready[machine])
      if(start>=first) continue
      const duration=times[j][k]
      choices.push([[-work[j],k,duration,start+duration][rule],j])
    }
    choices.sort((a,b)=>a[0]-b[0] || a[1]-b[1])
    state=(Math.imul(1664525,state)+1013904223)>>>0
    const pick=attempt && state%5===0 && choices.length>1 ? 1 : 0
    const j=choices[pick][1], duration=times[j][step[j]++]
    order[machine].push(j)
    job[j]=ready[machine]=Math.max(job[j],ready[machine])+duration
    work[j]-=duration
  }
  return order
}

function evaluate({routes,times},orders){
  const audit=prepareScheduleAudit({routes,times})
  const receipts=orders.map((order,i)=>audit.verify({
    scope:audit.scope,source:Math.floor(i/4),attempt:i%4,order,
  }))
  const review=(r,indices)=>audit.review(r,indices.map(i=>receipts[i]))
  const privateChoice=sources.map(r=>id(review(r,sources.map(q=>4*r+q)).selected))
  const mixed=(r,q,[left,right])=>review(r,[4*r+q,4*r+(q+1)%4,4*left+(q+2)%4,4*right+(q+3)%4])
  const diverse=(r,q)=>review(r,sources.map(i=>4*i+(q+i)%4))
  return {receipts,privateChoice,mixed,diverse}
}

const shops=load('shops'), actual=load('history')
assert.equal(actual.length,82)
assert.equal(shops.length,242)
const plans=shops.map(s=>sources.flatMap(r=>sources.map(q=>generate(s,r,q))))
const history=actual.map((times,i)=>{
  const shop=shops[i], {routes}=shop
  const forecast=evaluate(shop,plans[i])
  const realized=evaluate({routes,times},plans[i]).receipts
  const machine=new Array(routes[0].length).fill(0)
  const work=times.map((row,j)=>row.reduce((s,d,k)=>{machine[routes[j][k]]+=d;return s+d},0))
  const lb=Math.max(...machine,...work)
  const scaled=ids=>Math.floor((ids.reduce((sum,k)=>sum+realized[k].makespan,0)*1e6+2*lb)/(4*lb))
  return {
    name:shop.name,n:routes.length,m:machine.length,
    solo:forecast.privateChoice.map(k=>scaled([k,k,k,k])),
    pairs:sources.map(r=>pairs[r].map(p=>scaled(sources.map(q=>id(forecast.mixed(r,q,p).selected))))),
  }
})
function best(data,field){
  const sums=field(data[0]).map((_,i)=>data.reduce((total,item)=>total+field(item)[i],0))
  return sums.indexOf(Math.min(...sums))
}
const leader=best(history,h=>h.solo)
const choose=data=>sources.map(r=>pairs[r][best(data,h=>h.pairs[r])])
const fixed=choose(history)
const choices=shops.slice(82).map((s,k)=>{
  const dist=h=>Math.abs(h.n-s.routes.length)+Math.abs(h.m-s.routes[0].length)
  const nearby=[...history].sort((a,b)=>dist(a)-dist(b)||(a.name<b.name?-1:a.name>b.name?1:0)).slice(0,12)
  const directed=choose(nearby)
  const {privateChoice,mixed,diverse,receipts}=evaluate(s,plans[k+82])
  const rows=sources.flatMap(r=>sources.map(q=>{
    const d=mixed(r,q,directed[r])
    return [id(d.selected),privateChoice[r],id(d.restricted),
      id(mixed(r,q,fixed[r]).selected),id(diverse(r,q).selected),privateChoice[leader]]
  }))
  return {name:s.name,directed,rows,forecast:receipts.map(x=>x.makespan)}
})
for(const [f,data] of [['plans',plans],['choices',choices],['calibration',history]])
  writeFileSync(path(f),JSON.stringify(data)+'\n')
const lock={leader,fixed,inputs:hash('shops'),history:hash('history'),plans:hash('plans'),
  calibration:hash('calibration'),choices:hash('choices')}
const dest=new URL('lock.json',import.meta.url)
if(process.argv[3]==='--freeze') writeFileSync(dest,JSON.stringify(lock,null,2)+'\n',{flag:'wx'})
else assert.deepEqual(lock,JSON.parse(readFileSync(dest)))
console.log(lock)
