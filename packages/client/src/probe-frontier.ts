import {z} from 'zod'

const stamp=z.string().regex(/^sha256:[0-9a-f]{64}$/)
const index=z.int().min(0).max(4)
const count=z.int().min(1).max(100000)
const reward=z.number().min(-1500).max(1000)
const prior=z.strictObject({cluster:stamp,values:z.array(reward).length(5)})
const config=z.strictObject({
  scope:stamp, method:z.enum(['rotate','distance','frontier']),
  origins:z.array(stamp).length(5), sources:z.array(index).length(5),
  fit:z.array(stamp).min(1), prior:z.array(prior).min(2),
  schedule:z.array(z.strictObject({cluster:stamp,size:count})).min(1),
  budget:count,
})
const receipt=z.strictObject({scope:stamp,cluster:stamp,size:count,
  receiver:index,source:index,value:reward})
const packet=z.strictObject({scope:stamp,cluster:stamp,tick:z.int().nonnegative(),receipt:receipt.nullable()})
export type FrontierPlan=z.input<typeof config>
export type FrontierTick=z.input<typeof packet>

const k=1.645
type Moments={n:number,mean:number,m2:number}
function update(m:Moments,x:number):Moments {
  const n=m.n+1
  const step=x-m.mean
  return {n,mean:m.mean+step/n,m2:m.m2+step*step*m.n/n}
}
function lower(m:Moments) {
  return m.mean-k*Math.sqrt(m.m2/(m.n*(m.n-1)))
}

// The next lower bound is concave in one bounded observation. Its minimum
// is at an endpoint. Its maximum is at the clipped stationary point (or
// the cusp when dispersion is zero). This bounds possibility, not probability.
function frontier(m:Moments) {
  const lo=lower(update(m,-1500)), hi=lower(update(m,1000))
  const peak=m.mean+Math.sqrt((m.n+1)*m.m2/(m.n*(k*k-1)))
  const min=Math.min(lo,hi)
  const max=Math.max(lo,hi,lower(update(m,Math.min(1000,Math.max(-1500,peak)))))
  const bound=lower(m)
  const open=bound>0
  return Object.freeze({n:m.n,lower:bound,open,min,max,
    movable:open?min<=1e-9:m.mean>0 && max>=-1e-9,
    distance:Math.round(Math.abs(bound)*Math.sqrt(m.n)*1e6)})
}

/** Local shadow allocation only. Host authenticates the cohort, static
 * calibration, frozen source revisions and prior grants. No unseen rewards
 * or current candidate answers enter the selector. */
export function prepareProbeFrontier(raw:FrontierPlan) {
  const p=config.parse(raw)
  const ids=[...p.fit,...p.prior.map(r=>r.cluster),...p.schedule.map(r=>r.cluster)]
  if (ids.length!==new Set(ids).size || new Set(p.origins).size!==5 ||
      p.sources.some((source,i)=>source===i)) throw new Error('Invalid frontier cohort')
  const cost=p.schedule.reduce((n,r,t)=>n+(t%4===0?r.size:0),0)
  if (cost>p.budget) throw new Error('Insufficient paired probe budget')
  const states=p.sources.map((_,i)=>p.prior.reduce(
    (state,r)=>update(state,r.values[i]!),{n:0,mean:0,m2:0}))
  const initial=Object.freeze(states.map(frontier))
  let tick=0, closed=false
  let due: {receiver:number,source:number,cluster:string,size:number,tick:number}|null=null

  function next(activeScope:string|null, rawTick:FrontierTick) {
    if (closed) throw new Error('Probe frontier closed')
    closed=true
    if (activeScope!==p.scope) throw new Error('Inactive probe scope')
    const row=packet.parse(rawTick)
    const group=p.schedule[tick]
    if (!group || tick!==row.tick || row.scope!==p.scope || row.cluster!==group.cluster)
      throw new Error('Misbound probe tick')
    const r=row.receipt
    if (due && due.tick===tick) {
      if (!r || r.scope!==p.scope || r.cluster!==due.cluster || r.receiver!==due.receiver ||
          r.source!==due.source || r.size!==due.size) throw new Error('Missing or incorrect probe receipt')
      states[r.receiver]=update(states[r.receiver]!,r.value)
      due=null
    } else if (r) throw new Error('Premature or unsolicited probe feedback')
    const current=Object.freeze(states.map(frontier))
    let probe=null
    if (tick%4===0) {
      const round=tick/4
      const distanceOnly=p.method==='distance'
      const ordered=[0,1,2,3,4].sort((i,j)=>{
        const x=current[i]!, y=current[j]!
        const tie=(i+5-round%5)%5-(j+5-round%5)%5
        if (p.method==='rotate') return tie
        if (round%5===4) return x.n-y.n || tie
        return (distanceOnly?0:Number(y.movable)-Number(x.movable)) ||
          x.distance-y.distance || x.n-y.n || tie
      })
      const receiver=ordered[0]!
      probe=Object.freeze({receiver,source:p.sources[receiver]!,cluster:group.cluster,
        size:group.size,tick:tick+3})
      due=probe
    }
    tick++
    closed=tick===p.schedule.length
    return Object.freeze({current,probe})
  }
  return Object.freeze({initial,next,reserved:cost,retire(){closed=true}})
}
