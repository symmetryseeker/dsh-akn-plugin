import {z} from 'zod'

const id=z.string().regex(/^sha256:[0-9a-f]{64}$/)
const tag=z.strictObject({scope:id,item:id,revision:id})
const plan=tag.extend({
  receiver:id,
  reviewers:z.array(id).length(3),
  exposure:z.enum(['before','same'])
})
const pair=tag.extend({receiver:id,prior:id.nullable(),contextual:id.nullable()})
const receipt=tag.extend({
  reviewer:id,record:id,answer:id.nullable(),exposure:plan.shape.exposure
})
export type ExposurePlan=z.input<typeof plan>
export type ExposurePair=z.input<typeof pair>
export type ExposureReceipt=z.input<typeof receipt>

/** One vote per authorized provider group. The host attests provenance,
 * exposure to this revision (including indirect exposure) and answer keys.
 * Neither the material nor the receiver's choices are passed to the reader. */
export function prepareExposureReview(raw:ExposurePlan) {
  const p=plan.parse(raw)
  if(new Set([p.receiver,...p.reviewers]).size!==4)
    throw new Error('Distinct provider groups required')
  let closed=false
  return (input:ExposurePair, active:()=>z.input<typeof tag>|null,
          read:(reviewer:string)=>ExposureReceipt)=>{
    if(closed) throw new Error('Closed review')
    closed=true
    function match(v:z.input<typeof tag>) {
      if(v.scope!==p.scope||v.item!==p.item||v.revision!==p.revision)
        throw new Error('Review context changed')
    }
    const verify=()=>match(tag.parse(active()))
    verify()
    const v=pair.parse(input)
    match(v)
    if(v.receiver!==p.receiver) throw new Error('Receiver group changed')
    const seen=new Set<string>()
    let priorVotes=0,contextVotes=0
    if(v.prior!==null&&v.contextual!==null&&v.prior!==v.contextual) {
      for(const reviewer of p.reviewers) {
        verify()
        const r=receipt.parse(read(reviewer))
        match(r)
        if(r.exposure!==p.exposure||r.reviewer!==reviewer||seen.has(r.record))
          throw new Error('Invalid exposure or reused record')
        seen.add(r.record)
        if(r.answer===v.prior) priorVotes++
        if(r.answer===v.contextual) contextVotes++
      }
    }
    verify()
    const usePrior=v.prior!==null&&(v.contextual===null||priorVotes>contextVotes)
    const choice=usePrior?'prior':v.contextual===null?'missing':'contextual'
    return Object.freeze({choice,answer:usePrior?v.prior:v.contextual,
      exposure:p.exposure,reads:seen.size,priorVotes,contextVotes})
  }
}
