import {canonicalJson,sha256,type Digest} from '@aen/protocol'
import {z} from 'zod'
import {prepareBoundedCorrection} from './bounded-correction.js'
import type {CorrectionAccess} from './correction-index.js'

const digest=z.string().regex(/^sha256:[a-f0-9]{64}$/)
const positions=z.int().min(0).max(7)
const features=z.array(z.int().min(-10_000).max(10_000)).length(6)
const route=z.enum(['P','H','D'])
const leaf=z.strictObject({id:z.int().min(0).max(3),original:route,route})
  .refine(v=>v.route==='P'||v.original===v.route)
const condition={column:z.int().min(0).max(17),threshold:z.int()}
const child=z.union([leaf,z.strictObject({...condition,left:leaf,right:leaf})])
const policy=z.strictObject({
  revision:digest,
  tree:z.union([leaf,z.strictObject({...condition,left:child,right:child})]),
})
const header=z.strictObject({
  scope:digest,id:digest,source:positions,cut:z.int().min(0).max(3),
  anchor:z.int().min(0).max(4),features,
})
const query=z.strictObject({
  scope:digest,receiver:positions,frequency:z.int().min(0).max(2),
  length:z.int().positive(),features,totals:z.array(z.int().min(0).max(800_000_000)).length(5),
  headers:z.array(header).min(32).max(256),
})

export type HistoryPolicy=z.input<typeof policy>
export type HistoryQuery=z.input<typeof query>
export interface HistoryAuthority extends CorrectionAccess{
  policyDigest:Digest
  queryDigest:Digest
  generation:number
}

export const historyPolicyDigest=(v:HistoryPolicy)=>sha256(canonicalJson(['aen.local.history.policy.v1',policy.parse(v)]))
export const historyQueryDigest=(v:HistoryQuery)=>sha256(canonicalJson(['aen.local.history.query.v1',query.parse(v)]))

function state(q:HistoryQuery,bank:HistoryQuery['headers']){
  const [best,second]=[...q.totals].sort((a,b)=>a-b)
  const advantage=q.totals[0]!-best!
  const anchor=advantage>400_000?q.totals.indexOf(best!):0
  const items=bank.map(e=>({
    slot:e.source*4+e.cut,source:e.source,same:Number(e.anchor===anchor),
    distance:e.features.reduce((v,x,i)=>v+Math.abs(q.features[i]!-x),0),
  }))
  type Slot=typeof items[number]
  const byDistance=(a:Slot,b:Slot)=>a.distance-b.distance||a.slot-b.slot
  const own=items.filter(s=>s.source===q.receiver)
  const near=[...items].sort(byDistance).slice(0,4)
  const matched=[...items].sort((a,b)=>b.same-a.same||byDistance(a,b)).slice(0,4)
  const count=(a:Slot[])=>a.reduce((z,r)=>z+r.same,0)
  const sum=(a:Slot[])=>a.reduce((z,r)=>z+r.distance,0)
  const x=[q.frequency,q.length,anchor,...q.features,second!-best!,advantage,
    count(own),count(near),near.filter(h=>h.source!==q.receiver).length,
    count(items),sum(own),sum(near),sum(matched)]
  return {x,anchor}
}

/** Isolated evaluation. The host authenticates the frozen model, eligible
 * metadata, local inner totals and the current receiver generation. A
 * missing source invalidates the complete-panel policy before payload reads. */
export function prepareHistorySelector(input:HistoryPolicy){
  const model=policy.parse(input)
  const policyDigest=historyPolicyDigest(model)
  function choose(raw:HistoryQuery,get:()=>HistoryAuthority|null,read:(id:Digest)=>unknown){
    const q=query.parse(raw)
    const queryDigest=historyQueryDigest(q)
    const first=get()
    if(!first || !Number.isSafeInteger(first.generation) || first.generation<0) return null
    const generation=first.generation
    const slots=new Map<number,z.infer<typeof header>>()
    for(const h of q.headers){
      if(h.scope!==q.scope) return null
      const key=h.source*4+h.cut
      const prev=slots.get(key)
      if(prev && canonicalJson(h)!==canonicalJson(prev)) return null
      slots.set(key,h)
    }
    const headers=[...slots.values()]
    if(slots.size!==32 || new Set(headers.map(h=>h.id)).size!==32) return null
    function valid(a:HistoryAuthority|null){
      return a!==null && a.scope===q.scope && a.receiver===q.receiver && a.policyDigest===policyDigest &&
        a.queryDigest===queryDigest && a.generation===generation &&
        headers.every(h=>a.listed.has(h.id as Digest) && a.readable.has(h.id as Digest) &&
          !a.withdrawn.has(h.id as Digest))
    }
    if(!valid(first)) return null
    const {x,anchor}=state(q,headers)
    let branch=model.tree
    while('column' in branch) branch=x[branch.column]!<=branch.threshold?branch.left:branch.right
    const mode=({P:'private',H:'nearest',D:'matched'} as const)[branch.route]
    const access=()=>{
      const current=get()
      return valid(current)?current:null
    }
    const select=prepareBoundedCorrection(headers)
    const chosen=select({scope:q.scope,receiver:q.receiver,mode,anchor,features:q.features},access,read)
    if(!chosen || !access()) return null
    return Object.freeze({...chosen,policyDigest,queryDigest,leaf:branch.id,route:branch.route,
      original:branch.original,peerReads:chosen.slots.filter(slot=>(slot>>2)!==q.receiver).length})
  }
  return Object.freeze({policyDigest,choose})
}
