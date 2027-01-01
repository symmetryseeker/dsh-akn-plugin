import {z} from 'zod'

const digest = z.string().regex(/^sha256:[0-9a-f]{64}$/)
const tag = z.strictObject({scope:digest,revision:digest,item:digest})
const code = z.int().min(0).max(12)
const votes = z.tuple([code,code,code,code])
const plan = tag.extend({owner:digest,peer:digest,detail:z.enum(['ballot','summary'])})
const batch = tag.extend({source:digest,kind:z.literal('ballot'),votes})
const single = tag.extend({source:digest,kind:z.literal('summary'),answer:code,slot:z.int().min(0).max(3)})
export type AdjudicationPlan = z.input<typeof plan>
export type AdjudicationBallot = z.input<typeof batch>
export type AdjudicationEvidence = AdjudicationBallot | z.input<typeof single>
type Context = z.input<typeof tag>

function leaders(values:number[], eligible?:number[]) {
  const counts=new Map<number,number>()
  for(const v of values) if(v) counts.set(v,(counts.get(v)??0)+1)
  const pool=eligible??[...counts.keys()]
  const max=Math.max(0,...pool.map(v=>counts.get(v)??0))
  return pool.filter(v=>(counts.get(v)??0)===max)
}

/** Single-item offline replay. The host authenticates issuer, equality codes,
 * slot order and access. A summary is attested by its issuer, not re-counted.
 * One model's repeated samples never become four independent sources. */
export function prepareGuardedAdjudication(input:AdjudicationPlan) {
  const p=plan.parse(input)
  if(p.owner===p.peer) throw new Error('Distinct issuers required')
  let used=false
  return function decide(raw:AdjudicationBallot,active:()=>Context|null,
    read:(peer:string,detail:AdjudicationPlan['detail'])=>AdjudicationEvidence) {
    if(used) throw new Error('Closed adjudication')
    used=true
    const check=(c:Context)=>{
      if(c.scope!==p.scope||c.revision!==p.revision||c.item!==p.item)
        throw new Error('Changed adjudication context')
    }
    const verify=()=>check(tag.parse(active()))
    verify()
    const local=batch.parse(raw)
    check(local)
    if(local.source!==p.owner) throw new Error('Unexpected owner')
    const top=leaders(local.votes)
    const fallback=top[0]??0
    const reason=top.length===1?'unique':top.length?'tie':'missing'
    let answer=fallback
    let position=answer?local.votes.indexOf(answer):null
    let readSlots=0
    if(reason!=='unique') {
      verify()
      const rawReply=read(p.peer,p.detail)
      const report=p.detail==='ballot'?batch.parse(rawReply):single.parse(rawReply)
      check(report)
      if(report.source!==p.peer) throw new Error('Unexpected peer')
      const support=report.kind==='ballot'?report.votes:[report.answer]
      readSlots=support.length
      if(top.length) {
        // Keep the local ordering if the peer cannot separate the leading candidates.
        answer=leaders(support,top)[0]!
        position=local.votes.indexOf(answer)
      } else {
        answer=leaders(support)[0]??0
        position=answer?4+(report.kind==='ballot'?support.indexOf(answer):report.slot):null
      }
    }
    verify()
    return Object.freeze({position,answer,reason,readSlots,changed:answer!==fallback})
  }
}
