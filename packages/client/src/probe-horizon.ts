import {z} from 'zod'

const score=z.number().min(-1500).max(1000)
const samples=z.array(score).min(2).max(100000)
const stamp=z.string().regex(/^sha256:[0-9a-f]{64}$/)
const slot=z.int().min(0).max(4)
const size=z.int().min(0).max(100000)
const history=z.array(z.strictObject({doc:stamp,values:z.array(score).length(5)})).min(5).max(10000)
const plan=z.strictObject({
  scope:stamp,method:z.enum(['rotate','distance','frontier','single','horizon','optional']),
  origins:z.array(stamp).length(5),sources:z.array(slot).length(5),
  fit:history,gate:history,budget:size,
  schedule:z.array(z.strictObject({doc:stamp,size})).min(1).max(10000),
})
const packet=z.strictObject({scope:stamp,tick:size,doc:stamp,
  receipt:z.strictObject({scope:stamp,doc:stamp,receiver:slot,source:slot,size,value:score}).nullable()})
export type HorizonPlan=z.input<typeof plan>
export type HorizonPacket=z.input<typeof packet>
const k=1.645
const ids=[0,1,2,3,4]
type State={n:number,mean:number,m2:number}
function add(m:State,x:number):State {
  const n=m.n+1,d=x-m.mean
  return {n,mean:m.mean+d/n,m2:m.m2+d*d*m.n/n}
}
const moments=(xs:number[])=>xs.reduce(add,{n:0,mean:0,m2:0})
const bound=(m:State)=>m.mean-k*Math.sqrt(m.m2/(m.n*(m.n-1)))

// The concave lower statistic has its minimum at a box vertex. At a
// fixed mean of h new samples, zero within-block dispersion maximizes it.
function reach(m:State,h:number) {
  const {n,mean:mu,m2}=m
  const total=n+h
  const c2=k*k*n*h/(total-1)
  const peak=c2<=h*h?1000:Math.min(1000,mu+h*Math.sqrt(total*m2/(n*h*(c2-h*h))))
  const at=(x:number,spread:number)=>{
    const delta=x-mu
    return bound({n:total,mean:mu+h*delta/total,m2:m2+spread+n*h*delta*delta/total})
  }
  let min=Infinity
  for (let j=0;j<=h;j++)
    min=Math.min(min,at(-1500+2500*j/h,2500**2*j*(h-j)/h))
  const max=Math.max(at(peak,0),at(1000,0),at(-1500,0))
  const lower=bound(m),open=lower>0
  const possible=open?min<=1e-9:!(h*h<=c2 && mu<=0) && max>=-1e-9
  return {min,max,lower,open,possible}
}

export function probeReachability(values:readonly number[],h:number) {
  return Object.freeze(reach(moments(samples.parse(values)),z.int().min(1).max(64).parse(h)))
}

/** Isolated simulation. Caller must verify ownership, approval, document
 * grouping and prices. All choices precede access to the current outcomes. */
export function prepareProbeHorizon(input:HorizonPlan) {
  const p=plan.parse(input)
  const keys=[...p.fit,...p.gate,...p.schedule].map(x=>x.doc)
  if (new Set(keys).size!==keys.length || new Set(p.origins).size!==5 ||
      p.sources.some((j,i)=>i===j)) throw new Error('Invalid horizon cohort')
  const slots=p.schedule.flatMap((x,t)=>x.size && t%4===0?[t]:[])
  const reserved=slots.reduce((s,t)=>s+p.schedule[t]!.size,0)
  if (reserved>p.budget) throw new Error('Insufficient horizon budget')
  const future=Array<number>(p.schedule.length+1).fill(0)
  for (let t=p.schedule.length-1;t>=0;t--)
    future[t]=future[t+1]!+(t%4?p.schedule[t]!.size:0)
  const state=ids.map(i=>moments(p.gate.map(x=>x.values[i]!)))
  const initial=Object.freeze(state.map(x=>bound(x)>0))
  const cases=ids.map(i=>p.fit.map(x=>x.values[i]!))
  let tick=0,round=0,closed=false,spent=0,left=0,owner=-1
  let pending:{doc:string,receiver:number,source:number,size:number,tick:number}|null=null

  function forecast(i:number,h:number) {
    const rows=cases[i]!,m=state[i]!,r=reach(m,h)
    const remaining=future[slots[round+h-1]!+3]??0
    let effect=0
    if (remaining && r.possible) {
      // Use h consecutive fit documents for the hypothetical update.
      // Score each change on the NEXT fit document, outside this window.
      for (let s=0;s<rows.length;s++) {
        let x=m
        for (let j=0;j<h;j++) x=add(x,rows[(s+j)%rows.length]!)
        effect+=(Number(bound(x)>0)-Number(r.open))*rows[(s+h)%rows.length]!
      }
    }
    let pairs=0
    for (let j=0;j<h;j++) pairs+=p.schedule[slots[round+j]!]!.size
    const value=(remaining*effect/rows.length-3.25*pairs)/h
    return {receiver:i,h,priority:Math.round(value*1e6)}
  }

  function allocate() {
    const tie=(i:number)=>(i+5-round%5)%5
    if (left>0) return {receiver:owner,h:0,priority:null}
    if (p.method==='rotate') return {receiver:round%5,h:1,priority:null}
    if (p.method==='distance'||p.method==='frontier') {
      const r=state.map(m=>reach(m,1))
      const distance=(i:number)=>Math.round(Math.abs(r[i]!.lower)*Math.sqrt(state[i]!.n)*1e6)
      const count=(i:number)=>state[i]!.n
      const receiver=ids.slice().sort((i,j)=>{
        const sizeOrder=count(i)-count(j)||tie(i)-tie(j)
        if (round%5===4) return sizeOrder
        return (p.method==='distance'?0:Number(r[j]!.possible)-Number(r[i]!.possible))||
          distance(i)-distance(j)||sizeOrder
      })[0]!
      return {receiver,h:1,priority:null}
    }
    const windows=[1,2,4].filter(h=>round+h<=slots.length && (p.method!=='single'||h===1))
    const [best]=ids.flatMap(i=>windows.map(h=>forecast(i,h))).sort((a,b)=>
      b.priority-a.priority || a.h-b.h || state[a.receiver]!.n-state[b.receiver]!.n ||
      tie(a.receiver)-tie(b.receiver))
    if (!best) throw new Error('No horizon available')
    if (p.method==='optional' && best.priority<=0) return {...best,receiver:-1,h:0}
    return best
  }

  function next(active:string|null,raw:HorizonPacket) {
    if (closed) throw new Error('Closed horizon')
    closed=true
    if (active!==p.scope) throw new Error('Expired horizon')
    const x=packet.parse(raw),item=p.schedule[tick],r=x.receipt
    if (!item || x.tick!==tick || x.scope!==p.scope || x.doc!==item.doc)
      throw new Error('Incorrect horizon tick')
    if (pending?.tick===tick) {
      if (!r || r.doc!==pending.doc || r.scope!==p.scope || r.receiver!==pending.receiver ||
          r.source!==pending.source || r.size!==pending.size) throw new Error('Missing or incorrect return')
      state[r.receiver]=add(state[r.receiver]!,r.value)
      pending=null
    } else if (r) throw new Error('Unscheduled return')
    const mask=Object.freeze(state.map(x=>bound(x)>0))
    const decision=tick===slots[round]?Object.freeze(allocate()):null
    let probe=null
    if (decision) {
      if (decision.receiver>=0) {
        if (decision.h) {owner=decision.receiver;left=decision.h}
        left--
        spent+=item.size
        probe=Object.freeze({doc:item.doc,receiver:owner,source:p.sources[owner]!,size:item.size,tick:tick+3})
        pending=probe
      }
      round++
    }
    tick++
    closed=tick===p.schedule.length
    return Object.freeze({mask,decision,probe,spent})
  }
  return Object.freeze({initial,reserved,next,retire(){closed=true}})
}
