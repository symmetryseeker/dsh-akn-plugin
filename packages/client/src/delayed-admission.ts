import {z} from 'zod'

const digest = z.string().regex(/^sha256:[0-9a-f]{64}$/)
const count = z.int().min(0).max(1_000_000)
const size = z.int().positive().max(1_000_000)
const tally = z.strictObject({valid:count, gains:count, losses:count, changed:count, reads:count})
  .refine(t=>t.gains+t.losses<=t.changed && t.changed<=t.valid &&
    t.changed<=t.reads && t.reads<=4*t.valid)
const evidence = z.strictObject({scope:digest, cluster:digest, size, receivers:z.array(tally).length(5)})
  .refine(t=>t.receivers.every(r=>r.valid<=t.size))
const clock = z.strictObject({cluster:digest, size, probe:z.boolean()})
const plan = z.strictObject({
  scope:digest, fit:z.array(digest).min(1), prior:z.array(evidence).min(2),
  schedule:z.array(clock).min(1), delay:size, probeItemLimit:count,
})
const event = z.strictObject({scope:digest, cluster:digest, tick:count, receipt:evidence.nullable()})

export type DelayedAdmissionPlan = z.input<typeof plan>
export type DelayedAdmissionEvent = z.input<typeof event>

// Only valid first answers enter these paired cluster averages. The host uses
// a separate, fixed invalid-answer policy, identical in both comparison arms.
function summary(history:number[]) {
  const n=history.length
  if (n<2) return Object.freeze({n,lower:null,enabled:false})
  const mean=history.reduce((x,y)=>x+y,0)/n
  const se=Math.sqrt(history.reduce((s,x)=>s+(x-mean)**2,0)/(n*(n-1)))
  const lower=mean-1.645*se
  return Object.freeze({n,lower,enabled:lower>0})
}

/** Offline, single-task admission. Bind the task, receiver order, evidence
 * revision and authority in scope. The host schedules disjoint shadow probes,
 * authenticates receipts and independently verifies the contents and costs.
 * A probe can update admission only at its registered future tick. */
export function prepareDelayedAdmission(raw:DelayedAdmissionPlan) {
  const p=plan.parse(raw)
  const ids=[...p.fit,...p.prior.map(r=>r.cluster),...p.schedule.map(r=>r.cluster)]
  if (new Set(ids).size!==ids.length || p.prior.some(r=>r.scope!==p.scope))
    throw new Error('Overlapping or stale admission history')
  const reserved=p.schedule.reduce((n,r)=>n+(r.probe?r.size:0),0)
  if (reserved>p.probeItemLimit) throw new Error('Probe budget exceeded')
  const histories=Array.from({length:5},()=>[] as number[])
  function add(row:z.infer<typeof evidence>) {
    row.receivers.forEach((r,i)=>{
      if (r.valid>0) histories[i]!.push((1000*r.gains-1500*r.losses-r.changed-1.125*r.reads)/r.valid)
    })
  }
  for (const prior of p.prior) add(prior)
  const initial=Object.freeze(histories.map(summary))
  let tick=0, closed=false
  function next(activeScope:string|null, rawEvent:DelayedAdmissionEvent) {
    if (closed) throw new Error('Delayed admission closed')
    closed=true
    if (activeScope!==p.scope) throw new Error('Inactive admission scope')
    const input=event.parse(rawEvent)
    const current=p.schedule[tick]
    if (!current || input.tick!==tick || input.scope!==p.scope || input.cluster!==current.cluster)
      throw new Error('Unexpected admission tick')
    const due=p.schedule[tick-p.delay]
    const r=input.receipt
    if (due?.probe) {
      if (!r || r.scope!==p.scope || r.cluster!==due.cluster || r.size!==due.size)
        throw new Error('Missing or misbound delayed feedback')
      add(r)
    } else if (r) throw new Error('Unexpected feedback on unregistered tick')
    tick++
    closed=tick===p.schedule.length
    return Object.freeze({probe:current.probe, current:Object.freeze(histories.map(summary))})
  }
  return Object.freeze({next,initial,reserved,retire(){closed=true}})
}
