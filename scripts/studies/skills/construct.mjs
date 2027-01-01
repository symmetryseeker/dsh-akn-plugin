import {priorityCoefficients} from '../../../dist/client.js'
import {generate} from '../dispatching/planner.mjs'

// All numeric decisions are local. An identifier selects one fixed row.
// Baseline and private retry schedules retain their original study 97 seeds.
export function construct(shop,id){
  if(id===0 || id>=324) return generate(shop,0,id===0?0:id-323)
  const [a,b,c,d,e]=priorityCoefficients(id)
  const {routes,times}=shop, n=routes.length, m=routes[0].length
  const job=Array(n).fill(0), ready=Array(m).fill(0), step=Array(n).fill(0)
  const work=times.map(row=>row.reduce((x,y)=>x+y,0))
  const unit=Math.floor(work.reduce((x,y)=>x+y,0)/(n*m))
  const order=Array.from({length:m},()=>[])
  for(let count=0;count<n*m;count++){
    let first=Infinity,machine=-1
    for(let j=0;j<n;j++){
      const k=step[j]
      if(k===m) continue
      const h=routes[j][k],t=Math.max(job[j],ready[h])+times[j][k]
      if(t<first){first=t; machine=h}
    }
    let selected=-1, high=-Infinity
    for(let j=0;j<n;j++){
      const k=step[j]
      if(k===m || routes[j][k]!==machine) continue
      const start=Math.max(job[j],ready[machine])
      if(start>=first) continue
      const p=times[j][k], gap=Math.max(0,job[j]-ready[machine])
      const next=times[j][k+1]??0
      const lag=k+1<m?Math.max(0,ready[routes[j][k+1]]-start-p):0
      const score=4*work[j]+a*(m-k)*unit+b*p+c*gap+d*next+e*lag
      if(score>high){ high=score; selected=j }
    }
    const j=selected, p=times[j][step[j]++]
    order[machine].push(j)
    job[j]=ready[machine]=Math.max(job[j],ready[machine])+p
    work[j]-=p
  }
  return order
}
