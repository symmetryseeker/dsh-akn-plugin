import {portfolioOptions, preparePortfolioAllocation} from '../../../dist/client.js'

export const nodes = [0,1,2,3]
export const scope = 'aen98/classical/v1'
export const slots = (s,q) => [...s].map((x,i) => 4*Number(x)+(q+i)%4)
const ratio = (a,b) => Math.floor((2000*a+b)/(2*b))

export function features({name,routes,times}){
  const n=routes.length, m=routes[0].length
  const machine=Array(m).fill(0)
  const jobs=times.map((row,j) => row.reduce((sum,t,k) => {
    machine[routes[j][k]]+=t
    return sum+t
  },0))
  const total=jobs.reduce((s,t)=>s+t,0)
  const imbalance=loads=>{
    const max=loads.length*Math.max(...loads)
    return ratio(max-total,max)
  }
  const unique=new Set(routes.map(row=>row[0])).size, count=Math.min(n,m)
  const mad=times.flat().reduce((s,t)=>s+Math.abs(n*m*t-total),0)
  return {name,scope,features:[10*n,10*m,ratio(n,n+m),imbalance(machine),imbalance(jobs),
    ratio(count-unique,count),ratio(mad,n*m*total)]}
}

export function fit(history) {
  const policy=preparePortfolioAllocation(history)
  const losses=nodes.map(r=>{
    const i=portfolioOptions(r).indexOf(String(r).repeat(4))
    return history.reduce((s,h)=>s+h.loss[r][i],0)
  })
  const leader=losses.indexOf(Math.min(...losses))
  const decide=task=>({
    context:policy.allocate(task,'context').allocation,
    size:policy.allocate(task,'size').allocation,
  })
  return {decide,leader,fixed:policy.fixed}
}
