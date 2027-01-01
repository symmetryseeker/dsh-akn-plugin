import { criticalChain, type Graph } from './schedule-repair.js'

export type BlockMode = 'A' | 'I' | 'R'
export type BlockEdit = Readonly<{
  machine:number
  start:number
  jobs:readonly number[]
  gain:number
}>
export type BlockDraft = Readonly<{
  scope:string
  makespan:number
  features:readonly number[]
  order:()=>number[][]
  advance:(mode:BlockMode)=>BlockTrial
}>
export type BlockTrial = Readonly<{
  status:'applied'|'cycle'|'idle'
  draft:BlockDraft
  edits:readonly BlockEdit[]
  candidates:number
}>

function compare(a:BlockEdit,b:BlockEdit) {
  const cmp=b.gain-a.gain || a.machine-b.machine || a.start-b.start
  if(cmp) return cmp
  for(let i=0;i<a.jobs.length;i++) {
    const delta=a.jobs[i]!-b.jobs[i]!
    if(delta) return delta
  }
  return 0
}

function proposals(graph:Graph,previous?:number[][]) {
  const {duration,machines:m,order,byMachine,next,makespan:T}=graph
  const n=order[0]!.length
  const {path,prev,machine,position,before,after,end,rest}=criticalChain(graph)
  const adjacent:BlockEdit[]=[], inserts:BlockEdit[]=[], all:BlockEdit[]=[]
  let edges=0, longest=1
  for(let i=0;i<path.length;){
    const first=path[i]!, a=machine[first]!, start=position[first]!
    let j=i+1
    while(j<path.length && machine[path[j]!]===a) j++
    const last=path[j-1]!, len=j-i
    i=j
    if(len<2) continue
    edges+=len-1
    longest=Math.max(longest,len)
    const queue=order[a]!, block=queue.slice(start,start+len)
    const seen=new Set([block.join(',')])
    const op=(job:number)=>byMachine[a]![job]!
    const release=(job:number)=>end(before(op(job)))
    const tail=(job:number)=>rest(after(op(job)))
    const at=end(prev[first]!)
    function add(jobs:number[],kind:BlockMode) {
      const key=jobs.join(',')
      if(seen.has(key)) return
      seen.add(key)
      const old=previous?.[a]
      if(old && old.every((v,k)=>v===(k>=start && k<start+len ? jobs[k-start] : queue[k]))) return
      let clock=at, bound=0
      for(const job of jobs){
        clock=Math.max(clock,release(job))+duration[op(job)]!
        bound=Math.max(bound,clock+tail(job))
      }
      const gain=T-Math.max(bound,clock+rest(next[last]!))
      const edit=Object.freeze({machine:a,start,jobs:Object.freeze(jobs),gain})
      all.push(edit)
      if(kind!=='R') inserts.push(edit)
      if(kind==='A') adjacent.push(edit)
    }
    function move(from:number,to:number,kind:BlockMode){
      const jobs=block.slice()
      jobs.splice(to,0,jobs.splice(from,1)[0]!)
      add(jobs,kind)
    }
    move(0,1,'A')
    move(len-1,len-2,'A')
    for(let k=0;k<len;k++) for(const border of [0,len-1]) if(k!==border){
      move(border,k,'I')
      move(k,border,'I')
    }
    const restJobs=block.slice(), sorted:number[]=[]
    let clock=at
    while(restJobs.length){
      clock=Math.max(clock,Math.min(...restJobs.map(release)))
      const job=restJobs.filter(h=>release(h)<=clock).sort((x,y)=>tail(y)-tail(x)||x-y)[0]!
      sorted.push(job)
      restJobs.splice(restJobs.indexOf(job),1)
      clock+=duration[op(job)]!
    }
    add(sorted,'R')
  }

  adjacent.sort(compare)
  inserts.sort(compare)
  all.sort(compare)
  const batch:BlockEdit[]=[]
  for(const e of all){
    if(batch.length===4 || e.gain<=0) break
    if(!batch.some(x=>x.machine===e.machine)) batch.push(e)
  }
  if(!batch.length && all[0]) batch.push(all[0])
  const menus={A:adjacent.slice(0,1),I:inserts.slice(0,1),R:batch}
  const machineLoad=byMachine.map(row=>row.reduce((w,v)=>w+duration[v]!,0))
  const jobLoad=Array(n).fill(0) as number[]
  duration.forEach((v,k)=>{const h=Math.floor(k/m);jobLoad[h]=jobLoad[h]!+v})
  const scale=(x:number,y:number)=>Math.floor((2000*x+y)/(2*y))
  const features=Object.freeze([10*n,10*m,scale(n,n+m),scale(Math.max(...machineLoad,...jobLoad),T),
    scale(edges,path.length),scale(longest,n),scale(adjacent[0]?.gain??0,T),scale(inserts[0]?.gain??0,T)])
  return {menus,features,count:all.length}
}

/** A source can recommend an operator, never a queue or a cost. The audit
 * callback checks the entire transaction before the new state is exposed. */
export function blockDraft(scope:string, graph:Graph, verify:(order:number[][])=>Graph|null,
                           previous?:number[][]):BlockDraft {
  if(!graph.makespan) throw new Error('Block repair requires a positive makespan')
  const {menus,features,count}=proposals(graph,previous)
  function advance(mode:BlockMode):BlockTrial {
    if(mode!=='A' && mode!=='I' && mode!=='R') throw new Error('Invalid block operation')
    const edits=Object.freeze(menus[mode])
    const revised=graph.order.slice()
    for(const {machine:a,start,jobs} of edits) {
      const row=revised[a]!.slice()
      row.splice(start,jobs.length,...jobs)
      revised[a]=row
    }
    const updated=edits.length?verify(revised):null
    const status=updated?'applied':edits.length?'cycle':'idle'
    const draft=updated?blockDraft(scope,updated,verify,graph.order):blockDraft(scope,graph,verify)
    return Object.freeze({status,draft,edits,candidates:count})
  }
  return Object.freeze({scope,makespan:graph.makespan,features,advance,
    order:()=>graph.order.map(row=>row.slice())})
}
