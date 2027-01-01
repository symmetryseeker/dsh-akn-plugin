import {canonicalJson,sha256,type Digest} from '@aen/protocol'
import {z} from 'zod'
import type {CorrectionAccess} from './correction-index.js'

const digest=z.string().regex(/^sha256:[a-f0-9]{64}$/)
const node=z.int().min(0).max(7)
const action=z.int().min(0).max(4)
const descriptor=z.array(z.int().min(-10_000).max(10_000)).length(6)
const numeral=z.string().max(65).regex(/^(?:0|-?[1-9][0-9]{0,63})$/)
const matrix=z.array(z.array(numeral).min(1).max(48)).length(5)
  .refine(rows=>rows.every(r=>r.length===rows[0]!.length))
const gain=z.array(z.int().min(-5_000_000).max(5_000_000)).length(5)
const info=z.strictObject({
  scope:digest,source:node,cut:z.int().min(0).max(3),anchor:action,features:descriptor,
})
const header=info.extend({id:digest})
const request=z.strictObject({
  scope:digest,receiver:node,anchor:action,features:descriptor,
  mode:z.enum(['matched','private','nearest','fixed']),
})

export type BoundedCorrectionHeader=z.input<typeof header>
export type BoundedCorrectionRequest=z.input<typeof request>

export function boundedCorrectionDigest(raw:z.input<typeof info>,values:readonly number[]):Digest{
  const meta=info.parse(raw)
  const gains=gain.parse(values)
  if(gains[meta.anchor]!==0) throw new Error('The unchanged private action must have zero benefit')
  return sha256(canonicalJson(['aen.local.bounded.v1',meta,gains]))
}

/** Numerators share one positive scale. Returned numerators use 1599
 * times that scale. Each output stays within 5 sMAPE points of the
 * private coordinate for every possible label, including zero. */
export function projectForecastCorrection(raw:z.input<typeof matrix>,anchor:number,proposal:number){
  const rows=matrix.parse(raw)
  const base=rows[action.parse(anchor)]!, target=rows[action.parse(proposal)]!
  let clamped=0,changed=0
  const numerators=base.map((v,i)=>{
    const b=BigInt(v), q=BigInt(target[i]!)*1599n
    const lower=b*(b<0n?1681n:1521n)
    const upper=b*(b<0n?1521n:1681n)
    const result=q<lower?lower:q>upper?upper:q
    if(result!==q) clamped++
    if(result!==b*1599n) changed++
    return String(result)
  })
  return Object.freeze({factor:1599,numerators:Object.freeze(numerators),clamped,changed})
}

/** Closed shadow study. The trusted host binds the scope to network,
 * archive, recipient forecasts and action table. It supplies listable
 * headers and must enforce current grants on each individual read. */
export function prepareBoundedCorrection(records:readonly BoundedCorrectionHeader[]){
  const entries=z.array(header).max(256).parse(records)
  return (raw:BoundedCorrectionRequest,grants:()=>CorrectionAccess|null,read:(id:Digest)=>unknown)=>{
    const {scope,receiver,anchor,features,mode}=request.parse(raw)
    function allowed(a:CorrectionAccess|null,key:string){
      const id=key as Digest
      return a!==null && a.receiver===receiver && a.scope===scope &&
        a.listed.has(id) && a.readable.has(id) && !a.withdrawn.has(id)
    }
    const view=grants()
    const unique=new Map<number,typeof entries[number]>()
    for(const e of entries){
      if(e.scope!==scope || !allowed(view,e.id)) continue
      if(mode==='private' && e.source!==receiver) continue
      if(mode==='fixed' && (e.cut!==0 || (e.source+8-receiver)%8>=4)) continue
      const slot=4*e.source+e.cut
      const prev=unique.get(slot)
      if(prev && (prev.id!==e.id || prev.anchor!==e.anchor ||
         e.features.some((v,i)=>v!==prev.features[i]))) return null
      unique.set(slot,e)
    }
    const ranked=[...unique].map(([slot,item])=>({
      slot,item,penalty:Number(mode==='matched' && item.anchor!==anchor),
      distance:item.features.reduce((z,x,i)=>z+Math.abs(x-features[i]!),0),
    }))
    if(new Set(ranked.map(r=>r.item.id)).size!==ranked.length) return null
    ranked.sort((a,b)=>a.penalty-b.penalty || a.distance-b.distance || a.slot-b.slot)
    const picked=ranked.slice(0,4)
    if(picked.length!==4) return null
    const sums=[0,0,0,0,0]
    for(const {item} of picked){
      const {id,...meta}=item
      if(!allowed(grants(),id)) return null
      const result=gain.safeParse(read(id as Digest))
      if(!result.success || result.data[meta.anchor]!==0 ||
         boundedCorrectionDigest(meta,result.data)!==id) return null
      for(const [k,value] of result.data.entries()) sums[k]=sums[k]!+value
    }
    const final=grants()
    if(!picked.every(r=>allowed(final,r.item.id))) return null
    const best=Math.max(...sums)
    const proposal=best>400_000?sums.indexOf(best):anchor
    return Object.freeze({anchor,proposal,aboveMargin:best>400_000,
      slots:Object.freeze(picked.map(r=>r.slot)),
      receipts:Object.freeze(picked.map(r=>r.item.id as Digest))})
  }
}
