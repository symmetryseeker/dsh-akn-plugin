/** Internal graph view. Only the host auditor constructs this from a checked
 * order. Transferable features never authorize a patch on a different draft. */
export type RepairOption = Readonly<{
  machine: number
  position: number
  first: number
  second: number
  gain: number
  features: readonly number[]
}>

export type RepairDraft = Readonly<{
  scope: string
  makespan: number
  options: readonly RepairOption[]
  order: () => number[][]
  apply: (option: RepairOption) => RepairDraft
}>

export type Graph = {
  machines: number
  duration: number[]
  order: number[][]
  byMachine: Int32Array[]
  topological: number[]
  next: Int32Array
  start: Float64Array
  makespan: number
}

export function criticalChain(graph: Graph) {
  const {machines:m, duration, order, byMachine, topological, next, start, makespan:T} = graph
  const n = duration.length
  const prev = new Int32Array(n).fill(-1)
  const machine = new Int32Array(n), position = new Int32Array(n)
  order.forEach((row,a) => row.forEach((j,k) => {
    const v = byMachine[a]![j]!
    machine[v] = a
    position[v] = k
    if (k) prev[v] = byMachine[a]![row[k-1]!]!
  }))
  const before = (v:number) => v%m ? v-1 : -1
  const after = (v:number) => (v+1)%m ? v+1 : -1
  const end = (v:number) => v<0 ? 0 : start[v]!+duration[v]!
  const tail = new Float64Array(n)
  const rest = (v:number) => v<0 ? 0 : tail[v]!
  let final = n
  for (let i=n-1; i>=0; i--) {
    const v = topological[i]!
    tail[v] = duration[v]! + Math.max(rest(next[v]!),rest(after(v)))
    if (end(v)===T && v<final) final=v
  }
  const path: number[] = []
  for (let v=final; v>=0;) {
    path.push(v)
    const p = prev[v]!
    v = p>=0 && end(p)===start[v] ? p : before(v)
  }
  path.reverse()
  return {path,prev,machine,position,before,after,end,rest}
}

export function boundaryOptions(graph: Graph, last?: RepairOption): readonly RepairOption[] {
  const {duration,order,next,start,makespan:T} = graph
  if (!T) return Object.freeze([])
  const {path,prev,machine,position,before,after,end,rest} = criticalChain(graph)
  const ranked: RepairOption[] = []
  const propose = (k:number) => {
    const x = path[k]!, y = path[k+1]!, a = machine[x]!, p = position[x]!
    if (next[x]!==y) throw new Error('Nonadjacent critical edge')
    if (last?.machine===a && last.position===p) return
    const rx = end(before(x)), ry = end(before(y))
    const qx = rest(after(x)), qy = rest(after(y))
    const fy = Math.max(end(prev[x]!),ry)+duration[y]!
    const fx = Math.max(rx,fy)+duration[x]!
    const gain = T-Math.max(fy+qy,fx+Math.max(qx,rest(next[y]!)))
    const features = [gain,duration[x]!,duration[y]!,rx-ry,qx-qy,start[x]!]
      .map(z=>Math.floor((2000*z+T)/(2*T)))
    ranked.push(Object.freeze({machine:a,position:p,first:order[a]![p]!,second:order[a]![p+1]!,
      gain,features:Object.freeze(features)}))
  }
  for (let i=0; i<path.length;) {
    let j=i+1
    while (j<path.length && machine[path[j]!]===machine[path[i]!]) j++
    if (j-i>=2) propose(i)
    if (j-i>2) propose(j-2)
    i=j
  }
  ranked.sort((a,b)=>b.gain-a.gain || a.machine-b.machine || a.position-b.position)
  return Object.freeze(ranked.slice(0,2))
}
