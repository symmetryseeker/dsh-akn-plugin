import {z} from 'zod'
import {CertifiedWeightedReview, type WeightedReviewReply, type WeightedReviewStep} from './weighted-review.js'

const digest = z.string().regex(/^sha256:[0-9a-f]{64}$/)
const slot = z.int().min(0).max(4)
const weight = z.int().min(0).max(1_000_000_000)
const record = z.strictObject({
  item:digest, cluster:digest, receiver:slot, generation:digest, reads:slot,
  before:z.boolean(), after:z.boolean(), changed:z.boolean(),
}).refine(r=>(r.changed || r.before===r.after) && (!r.changed || (r.reads>0 && !(r.before && r.after))))
const policy = z.strictObject({
  generation:digest, roster:z.array(z.strictObject({origin:digest,weight})).length(5),
  fitClusters:z.array(digest).min(1), validation:z.array(record).min(10),
})
const request = z.strictObject({
  scope:digest, generation:digest, cluster:digest, receiver:slot, valid:z.boolean(),
})
export type AdmissionPolicy = z.input<typeof policy>
export type AdmissionRequest = z.input<typeof request>

// One unit per request + (1 request byte + 1 reply byte)/16, kept exact.
function summarize(rows: z.infer<typeof record>[]) {
  const groups = new Map<string,number[]>()
  for (const row of rows) {
    const block = groups.get(row.cluster) ?? []
    const benefit = !row.before && row.after ? 1000 : row.before && !row.after ? -1500 : 0
    block.push(benefit-Number(row.changed)-1.125*row.reads)
    groups.set(row.cluster,block)
  }
  const values = [...groups.values()].map(g=>g.reduce((a,b)=>a+b,0)/g.length)
  const n = values.length
  if (n<2) throw new Error('Insufficient validation clusters')
  const mean = values.reduce((a,b)=>a+b,0)/n
  const se = Math.sqrt(values.reduce((s,v)=>s+(v-mean)**2,0)/(n*(n-1)))
  const lower = mean-1.645*se
  return Object.freeze({n,mean,se,lower,admit:lower>0})
}

/** Offline cohort gate. Only the host can authenticate the validation ledger,
 * pin source revisions and authorize a task. A positive validation margin is
 * a selection heuristic, never an out-of-sample safety guarantee. */
export function prepareReceiverAdmission(input:AdmissionPolicy) {
  const p = policy.parse(input)
  if (new Set(p.roster.map(r=>r.origin)).size!==5) throw new Error('Duplicate source')
  const used = new Set(p.fitClusters)
  const coverage = new Map<string,{cluster:string,mask:number}>()
  for (const r of p.validation) {
    if (r.generation!==p.generation || used.has(r.cluster)) throw new Error('Stale or overlapping history')
    const item = coverage.get(r.item) ?? {cluster:r.cluster,mask:0}
    if (item.cluster!==r.cluster || (item.mask & (1<<r.receiver))) throw new Error('Invalid receipt coverage')
    item.mask |= 1<<r.receiver
    coverage.set(r.item,item)
  }
  if ([...coverage.values()].some(r=>r.mask!==31)) throw new Error('Missing receiver')
  for (const row of p.validation) used.add(row.cluster)
  const evidence = Object.freeze(p.roster.map((_,i)=>summarize(p.validation.filter(r=>r.receiver===i))))
  let active = true
  function start(raw:AdmissionRequest) {
    const row = request.parse(raw)
    if (!active || row.generation!==p.generation || used.has(row.cluster))
      throw new Error('Inactive or non-held-out request')
    const {scope,receiver,valid} = row
    const enabled = evidence[receiver]!.admit
    const run = enabled ? new CertifiedWeightedReview({
      scope,receiver,localTier:valid?1:0, options:5, margin:405465,order:'max_weight',
      fullAudit:false,limit:4,roster:p.roster.map(r=>({origin:r.origin,weights:[0,r.weight]})),
    }) : null
    let closed = false
    function step(current:string|null, reply?:WeightedReviewReply):WeightedReviewStep {
      if (closed) throw new Error('Admission session closed')
      closed = true
      if (!active || current!==scope) return {kind:'defer',reason:'scope'}
      if (!run) {
        if (reply!==undefined) throw new Error('Reply to suppressed request')
        return {kind:'decided',reference:receiver}
      }
      const decision = run.step(current,reply)
      if (!active) return {kind:'defer',reason:'scope'}
      if (decision.kind==='read') closed = false
      return decision
    }
    return Object.freeze({enabled,step})
  }
  return Object.freeze({evidence,start,retire(){active=false}})
}
