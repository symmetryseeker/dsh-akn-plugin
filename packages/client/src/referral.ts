import {z} from 'zod'

const digest=z.string().regex(/^sha256:[a-f0-9]{64}$/)
const answer=z.int().min(0).max(3) // 0 is an invalid completion
const valid=answer.min(1)
const slot=z.int().min(0).max(4)
const state=z.strictObject({scope:digest,revision:digest,task:digest})
const effect=z.int().min(-6010).max(4000) // quarter units
const plan=z.strictObject({scope:digest,revision:digest,origins:z.array(digest).length(5),
  receiver:slot,peers:z.tuple([slot,slot]),cells:z.array(z.tuple([effect,effect,effect,effect,effect])).length(4)})
const input=state.extend({first:answer,unknown:valid,advice:valid,unknownVotes:z.int().min(0).max(15)})
const receipt=state.extend({source:slot,trial:z.int().min(1).max(2),answer})
type State=z.input<typeof state>
export type ReferralPlan=z.input<typeof plan>
export type ReferralInput=z.input<typeof input>
export type ReferralReceipt=z.input<typeof receipt>

/** Single-use isolated replay. The host binds a frozen, authorized historical
 * estimate to this revision and authenticates each receipt. Planning cannot
 * access the two extra votes. No callback is invoked on the no-read path. */
export function prepareReferral(raw:ReferralPlan) {
  const p=plan.parse(raw)
  if (new Set(p.origins).size!==5||new Set([p.receiver,...p.peers]).size!==3)
    throw new Error('Repeated referral origin')
  let retired=false,started=false
  function decide(active:string|null,rawInput:ReferralInput) {
    if (retired||started) throw new Error('Closed referral')
    started=true
    const q=input.parse(rawInput)
    if (active!==p.scope||q.scope!==p.scope||q.revision!==p.revision)
      throw new Error('Inactive referral')
    const high=q.unknownVotes>=8
    if ((high&&q.advice!==q.unknown)||(!q.unknownVotes&&q.advice===q.unknown))
      throw new Error('Inconsistent advice')
    const cell=2*Number(high)+Number(q.first===q.unknown)
    const scores=p.cells[cell]!
    const local=([0,1,2] as const).reduce((i,j)=>scores[j]>scores[i]?j:i)
    const method=scores[4]>scores[3]?4:3
    const request=scores[method]-scores[local]>40
    const fallback=([q.first,q.advice,high?q.unknown:q.first] as const)[local]
    let consumed=false
    function finish(context:()=>State|null,read:(source:number,trial:number)=>ReferralReceipt) {
      if (retired||consumed) throw new Error('Closed referral')
      consumed=true
      function verify(raw:State|null) {
        const s=state.parse(raw)
        if (retired||s.scope!==p.scope||s.revision!==p.revision||s.task!==q.task)
          throw new Error('Stale referral')
      }
      verify(context())
      if (!request) return fallback
      const [x,y]=p.peers.map((source,j)=>{
        const r=receipt.parse(read(source,j+1))
        verify({scope:r.scope,revision:r.revision,task:r.task})
        if (r.source!==source||r.trial!==j+1) throw new Error('Unexpected referral receipt')
        verify(context())
        return r.answer
      })
      if (x!==0&&x===y) return x
      if (method===3||q.first===x||q.first===y) return q.first
      return x||y||q.first
    }
    return Object.freeze({cell,local,method,request,fallback,finish})
  }
  return Object.freeze({decide,retire(){retired=true}})
}
