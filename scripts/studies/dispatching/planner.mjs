// Shared unmodified rule, attempt seed and audit logic from study 97.
import {createHash} from 'node:crypto'
import {prepareScheduleAudit} from '../../../dist/client.js'

const sources=[0,1,2,3]
const id=c=>4*c.source+c.attempt

export function generate({name,routes,times},rule,attempt){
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

export function evaluate({routes,times},orders){
  const audit=prepareScheduleAudit({routes,times})
  const receipts=orders.map((order,i)=>audit.verify({
    scope:audit.scope,source:Math.floor(i/4),attempt:i%4,order,
  }))
  const review=(r,indices)=>audit.review(r,indices.map(i=>receipts[i]))
  const privateChoice=sources.map(r=>id(review(r,sources.map(q=>4*r+q)).selected))
  const mixed=(r,q,[left,right])=>review(r,[4*r+q,4*r+(q+1)%4,4*left+(q+2)%4,4*right+(q+3)%4])
  const diverse=(r,q)=>review(r,sources.map(i=>4*i+(q+i)%4))
  return {review,receipts,privateChoice,mixed,diverse}
}
