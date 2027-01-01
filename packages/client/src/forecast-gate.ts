import {canonicalJson,sha256,type Digest} from '@aen/protocol'
import {z} from 'zod'
import {pairedBets} from './paired-betting.js'
import {prepareCorrectionIndex,type CorrectionHeader,type CorrectionAccess} from './correction-index.js'

const digest=z.string().regex(/^sha256:[a-f0-9]{64}$/)
const tick=z.int().nonnegative()
const loss=tick.max(200_000_000)
const position=z.int().min(0).max(7)
const numerator=z.string().max(65).regex(/^(?:0|-?[1-9][0-9]{0,63})$/)
const candidates=z.array(z.array(numerator).min(1).max(48)).length(5)
  .refine(xs=>xs.every(x=>x.length===xs[0]!.length))
const abs=(x:bigint)=>x<0n?-x:x

/** Five complete local forecasts, as signed decimal integers using a
 * common positive scale. Ceiling of the maximum mean pairwise sMAPE
 * distance, in millionths of a percentage point. No outcomes required. */
export function forecastDiameter(raw:z.input<typeof candidates>):number{
  const xs=candidates.parse(raw).map(row=>row.map(x=>BigInt(x)))
  const length=BigInt(xs[0]!.length)
  let bound=0n
  for(let i=0;i<xs.length;i++) for(let j=0;j<i;j++){
    let top=0n, bottom=1n
    for(const [k,a] of xs[i]!.entries()){
      const b=xs[j]![k]!
      if(a===b) continue
      const divisor=abs(a)+abs(b)
      top=top*divisor+abs(a-b)*bottom
      bottom*=divisor
    }
    const divisor=length*bottom
    const upper=(200_000_000n*top+divisor-1n)/divisor
    if(upper>bound) bound=upper
  }
  return Number(bound)
}

const plan=z.strictObject({
  // Bind receiver build, task definition, host, cohort, revision and comparator.
  context:digest,
  mode:z.enum(['nearest','diverse']),
  margin:loss, cap:loss, costCap:loss,
  alphaMicros:z.int().min(1).max(999_999), familySize:z.int().min(1).max(1_000_000),
  startsAt:tick, expiresAt:tick,
  fit:z.array(digest).max(100_000),
  calibration:z.array(digest).max(100_000),
})
const receipt=z.strictObject({
  cluster:digest, observedAt:tick,
  members:z.array(z.strictObject({
    receiver:position, diameter:loss, privateLoss:loss, policyLoss:loss, extraCost:loss,
  })).length(8),
})
const evidence=z.strictObject({
  planDigest:digest, blocks:z.array(receipt).max(100_000),
})
const request=z.strictObject({
  context:digest, cluster:digest, scope:digest, receiver:position,
  features:z.array(z.int().min(-10_000).max(10_000)).length(6),
  predictions:candidates,
})

export type ForecastGatePlan=z.input<typeof plan>
export type ForecastGateEvidence=z.input<typeof evidence>
export type ForecastGateQuery=z.input<typeof request>
export type ForecastRoute='private'|'nearest'|'diverse'
export interface ForecastGateAuthority{
  planDigest:Digest
  evidenceDigest:Digest
  queryDigest:Digest
  now:number
  generation:number
  peerEnabled:boolean
}

function design(p:ForecastGatePlan){
  const all=[...p.fit,...p.calibration]
  if(p.margin>=p.cap || p.startsAt>=p.expiresAt || new Set(all).size!==all.length)
    throw new Error('Invalid limits or overlapping forecast clusters')
  return sha256(canonicalJson(['aen.local.forecast.plan.v1',p]))
}
export const forecastPlanDigest=(input:ForecastGatePlan)=>design(plan.parse(input))
export const forecastEvidenceDigest=(input:ForecastGateEvidence)=>
  sha256(canonicalJson(['aen.local.forecast.evidence.v1',evidence.parse(input)]))
export const forecastQueryDigest=(input:ForecastGateQuery)=>
  sha256(canonicalJson(['aen.local.forecast.query.v1',request.parse(input)]))

// Lower approximation to the existing equal-weight wealth mixture. Each
// nonnegative multiplication rounds down, including on the threshold.
function certify(p:ForecastGatePlan,blocks:z.infer<typeof receipt>[]){
  if(p.calibration.length!==blocks.length) throw new Error('Incomplete calibration')
  const unit=10n**18n
  const weights=pairedBets.map(f=>BigInt(32*f))
  const wealth=weights.map(()=>unit)
  const denom=32n*8n*BigInt(p.cap+p.costCap+p.margin)
  let aggregate=0n
  for(const [i,b] of blocks.entries()){
    if(b.cluster!==p.calibration[i] || b.observedAt>=p.startsAt)
      throw new Error('Stale, future or reordered calibration block')
    let net=0
    for(const [slot,m] of b.members.entries()){
      const gain=m.privateLoss-m.policyLoss
      const outside=m.diameter<=p.margin || m.diameter>p.cap
      if(slot!==m.receiver || m.extraCost>p.costCap || Math.abs(gain)>m.diameter ||
          (outside && gain!==0)) throw new Error('Inconsistent paired calibration receipt')
      net+=gain-m.extraCost
    }
    aggregate+=BigInt(net)
    const delta=BigInt(net-8*p.margin)
    for(const [j,w] of weights.entries())
      wealth[j]=wealth[j]!*(denom+w*delta)/denom
  }
  const total=wealth.reduce((a,b)=>a+b,0n)
  const scale=BigInt(weights.length)*unit
  const admitted=total*BigInt(p.alphaMicros)>scale*BigInt(p.familySize)*1_000_000n
  return Object.freeze({admitted,blocks:blocks.length,netMicros:aggregate.toString(),
    wealthFloor:(total/scale).toString()})
}

/** Offline only. The host authenticates the preregistered design, full
 * independently audited calibration ledger and query, and must revoke the
 * seal on drift, withdrawal or task switches. No grant is created here. */
export function prepareForecastGate(input:ForecastGatePlan,history:ForecastGateEvidence){
  const p=plan.parse(input)
  const planDigest=design(p)
  const e=evidence.parse(history)
  if(e.planDigest!==planDigest) throw new Error('Wrong forecast design')
  const evidenceDigest=forecastEvidenceDigest(e)
  const summary=certify(p,e.blocks)
  const used=new Set([...p.fit,...p.calibration])
  function decide(raw:ForecastGateQuery,authority:()=>ForecastGateAuthority|null,
                  open:(mode:ForecastRoute)=>readonly CorrectionHeader[],
                  grants:()=>CorrectionAccess|null,read:(id:Digest)=>unknown){
    const q=request.parse(raw)
    if(q.context!==p.context || used.has(q.cluster)) return null
    const queryDigest=forecastQueryDigest(q)
    const first=authority()
    if(!first) return null
    const {generation,peerEnabled}=first
    let last=p.startsAt
    function current(a:ForecastGateAuthority|null){
      if(!a || a.planDigest!==planDigest || a.evidenceDigest!==evidenceDigest ||
         a.queryDigest!==queryDigest || !Number.isSafeInteger(generation) || generation<0 ||
         a.generation!==generation || typeof peerEnabled!=='boolean' || a.peerEnabled!==peerEnabled ||
         !Number.isSafeInteger(a.now) || a.now<last || a.now>=p.expiresAt) return false
      last=a.now
      return true
    }
    if(!current(first)) return null
    const diameter=forecastDiameter(q.predictions)
    const reason=!peerEnabled?'disabled':diameter<=p.margin?'low-upside':
      diameter>p.cap?'over-limit':!summary.admitted?'uncertified':'admitted'
    const mode=reason==='admitted'?p.mode:'private'
    if(!current(authority())) return null
    const select=prepareCorrectionIndex(open(mode))
    const access=()=>{
      if(!current(authority())) return null
      const view=grants()
      return current(authority())?view:null
    }
    const result=select({scope:q.scope,receiver:q.receiver,features:q.features,mode},access,
      id=>current(authority())?read(id):null)
    if(!result || !current(authority())) return null
    return Object.freeze({mode,reason,diameter,planDigest,evidenceDigest,queryDigest,...result})
  }
  return Object.freeze({summary,planDigest,evidenceDigest,decide})
}
