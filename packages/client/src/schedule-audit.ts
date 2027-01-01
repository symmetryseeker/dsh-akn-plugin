import { blockDraft } from './schedule-block.js'
export type { BlockMode, BlockEdit, BlockDraft, BlockTrial } from './schedule-block.js'
import { boundaryOptions, type RepairDraft, type RepairOption } from './schedule-repair.js'
export type { RepairDraft, RepairOption } from './schedule-repair.js'
import { z } from 'zod'
import { canonicalJson, sha256, type Digest } from '@aen/protocol'

class CyclicSchedule extends Error {}

const index = z.int().nonnegative()
const matrix = z.array(z.array(index).min(1).max(128)).min(1).max(128)
const instance = z.strictObject({ routes:matrix, times:matrix })
const offer = z.strictObject({
  scope:z.string(), source:index, attempt:index, order:matrix,
})

export type DispatchOffer = z.input<typeof offer>
export type DispatchReceipt = Readonly<{ source:number; attempt:number; makespan:number }>

function permutation(row:number[], size:number) {
  return row.length===size && row.every(x=>x<size) && new Set(row).size===size
}

/** Read-only planning sandbox. The host supplies permitted plans for this one
 * problem. Rebuild both precedence graphs, never take a reported end time.
 * A receipt refers to the supplied time estimates, not an observed outcome. */
export function prepareScheduleAudit(raw:z.input<typeof instance>) {
  const {routes,times}=instance.parse(raw)
  const n=routes.length, m=routes[0]!.length, size=n*m
  if (times.length!==n || routes.some(row=>!permutation(row,m)) ||
      times.some(row=>row.length!==m || row.some(t=>t>1_000_000))) throw new Error('Invalid shop')
  const scope:Digest=sha256(canonicalJson(['aen.schedule.v1',routes,times]))
  const byMachine=Array.from({length:m},()=>new Int32Array(n))
  routes.forEach((row,j)=>row.forEach((machine,k)=>{byMachine[machine]![j]=j*m+k}))
  const durations=times.flat()
  const checked=new WeakMap<DispatchReceipt,Set<number>>()

  function analyze(input:DispatchOffer) {
    const {scope:bound,source,attempt,order}=offer.parse(input)
    if (bound!==scope || order.length!==m || order.some(row=>!permutation(row,n)))
      throw new Error('Invalid schedule offer')
    const incoming=new Int32Array(size), peer=new Int32Array(size).fill(-1)
    const links=new Set<number>()
    for(let i=0;i<size;i++) incoming[i]=i%m===0 ? 0 : 1
    order.forEach((jobs,machine)=>{
      let prior=-1
      for(const job of jobs){
        const v=byMachine[machine]![job]!
        // Encode the machine and both endpoints, with n for the start marker.
        links.add((machine*(n+1)+(prior<0?n:Math.floor(prior/m)))*n+job)
        if(prior>=0){
          peer[prior]=v
          incoming[v]=incoming[v]!+1
        }
        prior=v
      }
    })
    const ready:number[]=[]
    for(let i=0;i<size;i++) if(!incoming[i]) ready.push(i)
    const start=new Float64Array(size)
    let longest=0
    for(let pos=0;pos<ready.length;pos++){
      const v=ready[pos]!, finish=start[v]!+durations[v]!
      longest=Math.max(longest,finish)
      for(const next of [(v+1)%m ? v+1 : -1,peer[v]!]){
        if(next<0) continue
        start[next]=Math.max(start[next]!,finish)
        incoming[next]=incoming[next]!-1
        if(!incoming[next]) ready.push(next)
      }
    }
    if(ready.length!==size) throw new CyclicSchedule('Cyclic schedule')
    const receipt=Object.freeze({source,attempt,makespan:longest})
    checked.set(receipt,links)
    return {receipt,order,ready,peer,start}
  }

  function verify(input:DispatchOffer) {
    return analyze(input).receipt
  }

  // Applying a recommendation always rebuilds the local precedence graph.
  // No serialized patch is a capability and the parent stays available for rollback.
  function draft(input:DispatchOffer,last?:RepairOption):RepairDraft {
    const {receipt,order,ready,peer,start}=analyze(input)
    const options=boundaryOptions({machines:m,duration:durations,order,byMachine,
      topological:ready,next:peer,start,makespan:receipt.makespan},last)
    function apply(option:RepairOption) {
      if(!options.includes(option)) throw new Error('Unbound repair option')
      const revised=order.slice()
      const a=option.machine, p=option.position
      revised[a]=order[a]!.slice()
      revised[a]![p]=option.second
      revised[a]![p+1]=option.first
      return draft({scope,source:receipt.source,attempt:receipt.attempt,order:revised},option)
    }
    return Object.freeze({scope,makespan:receipt.makespan,options,apply,
      order:()=>order.map(row=>row.slice())})
  }

  function beginBlockRepair(input:DispatchOffer) {
    const graph=(checked:ReturnType<typeof analyze>)=>({
      machines:m,duration:durations,order:checked.order,byMachine,topological:checked.ready,
      next:checked.peer,start:checked.start,makespan:checked.receipt.makespan,
    })
    const initial=analyze(input)
    const {source,attempt}=initial.receipt
    return blockDraft(scope,graph(initial),(order)=>{
      try { return graph(analyze({scope,source,attempt,order})) }
      catch (error) {
        if(error instanceof CyclicSchedule) return null
        throw error
      }
    })
  }

  function review(receiver:number, candidates:readonly DispatchReceipt[]) {
    index.parse(receiver)
    const rows=Array.from(candidates)
    if(rows.length!==4 || rows.some(c=>!checked.has(c)) ||
       new Set(rows.map(c=>c.source+'/'+c.attempt)).size!==4)
      throw new Error('Expected four distinct verified proposals')
    const local=rows.filter(c=>c.source===receiver)
    if(!local.length) throw new Error('Local proposal required')
    const links=new Set<number>()
    for(const c of local) for(const key of checked.get(c)!) links.add(key)
    const novel=(c:DispatchReceipt)=>{
      for(const key of checked.get(c)!) if(!links.has(key)) return true
      return false
    }
    rows.sort((a,b)=>a.makespan-b.makespan || Number(b.source===receiver)-Number(a.source===receiver) ||
      a.source-b.source || a.attempt-b.attempt)
    const selected=rows[0]!
    return Object.freeze({selected,restricted:rows.find(c=>!novel(c))!,novel:novel(selected)})
  }
  return Object.freeze({scope,verify,review,beginBlockRepair,beginRepair:(input:DispatchOffer)=>draft(input)})
}
