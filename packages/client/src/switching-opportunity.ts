import {z} from 'zod'

const id=z.string().regex(/^sha256:[0-9a-f]{64}$/)
const loss=z.int().min(-1_000_000_000).max(1_000_000_000)
const panel=z.strictObject({
  scope:id,kind:z.literal('paired-development'),
  roster:z.array(z.strictObject({unit:id,receiver:id,context:id})).min(1).max(100000),
  receipts:z.array(z.strictObject({scope:id,unit:id,left:loss,right:loss,chosen:z.enum(['left','right'])})).max(100000)
})
export type SwitchingPanel=z.input<typeof panel>

/** Lower loss wins. For utility enter its negative, in fixed integer units.
 * The host pins paired checkpoints, complete roster, and the ONLY signals
 * a deterministic selector may use before acting. No single-arm imputation.
 * This is a retrospective ceiling on one finite panel, not a policy score
 * or a population guarantee. Do not select test families using it. */
export function auditSwitchingOpportunity(raw:SwitchingPanel) {
  const p=panel.parse(raw)
  const rows=new Map(p.roster.map(r=>[r.unit,r]))
  if(rows.size!==p.roster.length||p.receipts.length!==rows.size) throw new Error('Invalid paired roster')
  const totals=new Map<string,[number,number]>()
  const buckets=new Map<string,[number,number,string]>()
  let oracle=0,selected=0,constantWithinContext=true
  for(const r of p.receipts) {
    const meta=rows.get(r.unit)
    if(!meta||r.scope!==p.scope) throw new Error('Unknown or repeated paired receipt')
    rows.delete(r.unit)
    const t=totals.get(meta.receiver)??[0,0]
    t[0]+=r.left;t[1]+=r.right
    totals.set(meta.receiver,t)
    const key=meta.receiver+meta.context
    const b=buckets.get(key)??[0,0,r.chosen]
    b[0]+=r.left;b[1]+=r.right
    if(b[2]!==r.chosen) constantWithinContext=false
    buckets.set(key,b)
    oracle+=Math.min(r.left,r.right)
    selected+=r[r.chosen]
  }
  const fixed=[...totals.values()].reduce((s,v)=>s+Math.min(v[0],v[1]),0)
  const contextual=[...buckets.values()].reduce((s,v)=>s+Math.min(v[0],v[1]),0)
  return Object.freeze({fixed,contextual,oracle,selected,constantWithinContext,
    potential:fixed-oracle,visible:fixed-contextual,unavailable:contextual-oracle,
    regret:selected-oracle,net:fixed-selected})
}
