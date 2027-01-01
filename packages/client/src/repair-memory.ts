import { z } from 'zod'

const component = z.int().min(-10000).max(10000)
const key = z.string().min(1).max(256)
const query = z.strictObject({
  scope:key, task:key, step:z.int().min(0).max(5),
  features:z.array(component).length(12),
})
const duration = z.int().min(1).max(1_000_000_000)
const observation = query.extend({
  source:z.int().min(0).max(3),
  rank:z.int().nonnegative(),
  actual:z.tuple([duration,duration,duration]),
})

export type RepairObservation = z.input<typeof observation>

/** Local research snapshot. The host must first filter source permissions,
 * revisions and withdrawals. Supply exactly one observation per task/step.
 * Only a ranked alternative can be suggested, never a foreign machine order. */
export function prepareRepairMemory(scope:string, records:readonly RepairObservation[]) {
  key.parse(scope)
  const data=z.array(observation).max(60_000).parse(records)
  const tasks=new Map<string,number>(), ranks=new Map<number,string>()
  const steps=Array.from({length:6},()=>new Set<string>())
  const entries=data.map(row=>{
    const {rank,task,step,source}=row
    if(row.scope!==scope || steps[step]!.has(task) ||
       (tasks.has(task) && tasks.get(task)!==rank) || (ranks.has(rank) && ranks.get(rank)!==task))
      throw new Error('Duplicate or mixed repair observations')
    tasks.set(task,rank)
    ranks.set(rank,task)
    steps[step]!.add(task)
    const [base,first,second]=row.actual
    const reward=Math.floor((2_000_000*(first-second)+base)/(2*base))
    return {row,reference:Object.freeze({rank,task,step,source,reward})}
  })
  function suggest(input:z.input<typeof query>,mode:'matched'|'fixed') {
    const target=query.parse(input)
    if(target.scope!==scope || tasks.has(target.task) || (mode!=='matched' && mode!=='fixed'))
      throw new Error('Unexpected repair target')
    const pool=entries.filter(e=>e.row.step===target.step).map(({row,reference})=>({
      reference,distance:row.features.reduce((s,x,i)=>s+Math.abs(x-target.features[i]!),0),
    }))
    pool.sort((a,b)=>a.distance-b.distance || a.reference.rank-b.reference.rank)
    const evidence=Object.freeze(pool.slice(0,mode==='matched'?12:pool.length).map(e=>e.reference))
    const sum=evidence.reduce((s,h)=>s+BigInt(h.reward),0n)
    return Object.freeze({option:sum>0n ? 1 : 0,evidence})
  }
  return Object.freeze({suggest})
}
