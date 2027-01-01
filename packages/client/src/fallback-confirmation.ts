import {z} from 'zod'

const digest=z.string().regex(/^sha256:[0-9a-f]{64}$/)
const tag=z.strictObject({scope:digest,revision:digest,item:digest})
const plan=tag.extend({proposer:digest,reviewer:digest})
const sample=z.strictObject({record:digest,answer:digest.nullable()})
const local=tag.extend({origin:digest,samples:z.array(sample).length(4)})
const check=z.strictObject({record:digest,agrees:z.boolean()})
const receipt=tag.extend({origin:digest,candidate:digest,checks:z.array(check).length(4)})
export type FallbackPlan=z.input<typeof plan>
export type FallbackProposal=z.input<typeof local>
export type FallbackReceipt=z.input<typeof receipt>
type Context=z.input<typeof tag>

/** Isolated fallback after an absent answer. The host attests the two origins,
 * distinct records, canonical answer identities and authorization of the edge.
 * Agreement is not an independent truth label. No substitute answer is accepted. */
export function prepareFallbackConfirmation(raw:FallbackPlan) {
  const p=plan.parse(raw)
  if(p.proposer===p.reviewer) throw new Error('A separate reviewer is required')
  let used=false
  return function decide(input:FallbackProposal,active:()=>Context|null,
    ask:(reviewer:string,candidate:string)=>FallbackReceipt) {
    if(used) throw new Error('Closed fallback check')
    used=true
    const same=(c:Context)=>{
      if(c.scope!==p.scope||c.revision!==p.revision||c.item!==p.item)
        throw new Error('Changed fallback context')
    }
    const verify=()=>same(tag.parse(active()))
    verify()
    const v=local.parse(input)
    same(v)
    if(v.origin!==p.proposer) throw new Error('Wrong proposer')
    const seen=new Set<string>()
    function register(record:string) {
      if(seen.has(record)) throw new Error('Reused sample')
      seen.add(record)
    }
    const counts=new Map<string,number>()
    for(const s of v.samples) {
      register(s.record)
      if(s.answer!==null) counts.set(s.answer,(counts.get(s.answer)??0)+1)
    }
    let candidate:string|null=null,support=0
    for(const [key,n] of counts) if(n>support) { candidate=key; support=n }
    let confirmations:number|null=null
    if(candidate!==null&&support>=2) {
      verify()
      const r=receipt.parse(ask(p.reviewer,candidate))
      same(r)
      if(r.origin!==p.reviewer||r.candidate!==candidate) throw new Error('Unmatched review')
      for(const c of r.checks) register(c.record)
      confirmations=r.checks.filter(c=>c.agrees).length
    }
    verify()
    const accepted=confirmations!==null&&confirmations>=2
    const reason=candidate===null?'missing':support<2?'local-split':accepted?'corroborated':'unconfirmed'
    return Object.freeze({answer:accepted?candidate:null,reason,support,confirmations,
      reads:confirmations===null?0:4})
  }
}
