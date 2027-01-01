import {z} from 'zod'

const id = z.string().regex(/^sha256:[0-9a-f]{64}$/)
const tag = z.strictObject({scope:id, revision:id, item:id})
const vote = z.int().min(0).max(8)
const pair = z.tuple([vote,vote])
const plan = tag.extend({
  receiver:id, peer:id, preferred:id,
  policy:z.enum(['private','exchange','disagreement','local-ties','preferred-only']),
})
const initial = tag.extend({source:id, first:pair})
const receipt = tag.extend({source:id, last:pair})
export type ReciprocalPlan = z.input<typeof plan>
export type ReciprocalSignal = z.input<typeof initial>
export type ReciprocalReceipt = z.input<typeof receipt>
type Tag = z.input<typeof tag>

function mode(answers:number[]) {
  const counts = new Map<number,number>()
  for (const v of answers) if (v) counts.set(v,(counts.get(v)??0)+1)
  let best=0, count=0
  for (const [v,n] of counts) if (n>count) { best=v; count=n }
  return best
}

/** One isolated receiver, one immutable task and one read. The host authorizes
 * the directed edge, binds vote codes to exact answer equality and authenticates
 * the initiator's one-bit request. A different issuer need not be independent. */
export function prepareReciprocalReview(input:ReciprocalPlan) {
  const p=plan.parse(input)
  if (p.receiver===p.peer || ![p.receiver,p.peer].includes(p.preferred))
    throw new Error('Invalid review origins')
  let used=false
  return function decide(raw:ReciprocalSignal, requested:boolean,
    active:()=>Tag|null, read:(source:string)=>ReciprocalReceipt) {
    if (used) throw new Error('Closed review')
    used=true
    const check=(x:Tag)=>{
      if (x.scope!==p.scope||x.item!==p.item||x.revision!==p.revision)
        throw new Error('Changed review context')
    }
    const verify=()=>check(tag.parse(active()))
    verify()
    const q=initial.parse(raw)
    check(q)
    if (q.source!==p.receiver || typeof requested!=='boolean') throw new Error('Invalid receiver or request')
    const agreed=q.first[0]!==0 && q.first[0]===q.first[1]
    const initiator=p.receiver!==p.preferred
    if (p.policy==='disagreement' && initiator && requested===agreed)
      throw new Error('Inconsistent disagreement signal')
    const share=p.policy!=='private' && (p.policy!=='disagreement'||requested)
    const source=share?p.peer:p.receiver
    verify()
    const evidence=receipt.parse(read(source))
    check(evidence)
    if (evidence.source!==source) throw new Error('Wrong review source')
    const localFirst=!share || p.policy==='local-ties' || !initiator
    const [a,b]=localFirst?[q.first,evidence.last]:[evidence.last,q.first]
    const answer=mode(p.policy==='preferred-only' ? a : [...a,...b])
    verify()
    return Object.freeze({answer,source,shared:share,agreed,issuers:share?2:1,
      reason:!share ? (p.policy==='private'?'private':'request-withheld')
        : agreed?'single-issuer-agreement':'unresolved'})
  }
}
