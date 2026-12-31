import {z} from 'zod'
import {prepareDissentReview, type DissentCheck, type DissentPlan, type DissentRequest} from './dissent.js'

const digest=z.string().regex(/^sha256:[a-f0-9]{64}$/)
const history=z.strictObject({
  scope:digest,revision:digest,task:digest,
  neighbors:z.array(z.strictObject({group:digest,answer:z.int().min(0).max(255)})).max(7)
})
export type NeighborHistory=z.input<typeof history>

/** Isolated replay. The host authenticates and authorizes the seven nearest
 * historical groups before lookup. Advice cannot invalidate a candidate or
 * introduce an answer outside the panel. Only hard checks can refute it. */
export function prepareNeighborReview(input:DissentPlan,check:DissentCheck,
  lookup:(task:string)=>NeighborHistory) {
  const base=prepareDissentReview(input,check)
  let closed=false,retired=false
  function decide(active:string|null,raw:DissentRequest) {
    if (closed||retired) throw new Error('Closed neighbor review')
    closed=true
    const request=structuredClone(raw)
    const hard=base.decide(active,request)
    const {scope,revision,task,votes}=request
    const h=history.parse(lookup(task))
    if (retired||h.scope!==scope||h.revision!==revision||h.task!==task)
      throw new Error('Inactive neighbor history')
    if (new Set(h.neighbors.map(n=>n.group)).size!==h.neighbors.length)
      throw new Error('Repeated neighbor group')
    const counts=new Map<number,number>()
    for (const {answer} of h.neighbors) counts.set(answer,(counts.get(answer)??0)+1)
    // Map order breaks ties by the closest supporting example.
    const [advice,support]=[...counts].sort((a,b)=>b[1]-a[1])[0]??[null,0]
    const match=votes.findIndex((v,i)=>v.answer===advice&&!hard.refuted[i])
    const available=hard.reason!=='unverified'&&match>=0&&h.neighbors.length===7
    const loose=available?match:hard.chosen
    const chosen=support>=5?loose:hard.chosen
    const reason=chosen!==hard.chosen?'corroborated':hard.reason
    closed=false
    return Object.freeze({hard,chosen,loose,reason,advice,support})
  }
  return Object.freeze({decide,retire(){retired=true;base.retire()}})
}
