import {canonicalJson,sha256,type Digest} from '@aen/protocol'
import {z} from 'zod'

const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/)
const node = z.int().min(0).max(7)
const position = z.int().min(0).max(3)
const descriptor = z.array(z.int().min(-10_000).max(10_000)).length(6)
const payoff = z.array(z.int().min(-200_000_000).max(200_000_000)).length(4)
const metadata = z.strictObject({scope:digest,source:node,cut:position,features:descriptor})
const header = metadata.extend({id:digest})
const query = z.strictObject({scope:digest,receiver:node,features:descriptor,
  mode:z.enum(['diverse','private','nearest','fixed'])})
export type CorrectionHeader = z.input<typeof header>
export type CorrectionQuery = z.input<typeof query>

export function correctionDigest(info:z.input<typeof metadata>,gains:readonly number[]):Digest{
  return sha256(canonicalJson(['aen.local.correction.v1',metadata.parse(info),payoff.parse(gains)]))
}

/** All IDs must be attested by the host. The digest binds the local action
 * table, origin and snapshot. It is not an identity credential or a grant. */
export interface CorrectionAccess{
  scope:Digest
  receiver:number
  listed:ReadonlySet<Digest>
  readable:ReadonlySet<Digest>
  withdrawn:ReadonlySet<Digest>
}

/** Offline four-action study. Repeated relays must carry the original header.
 * Only already listable metadata belongs in the local index. */
export function prepareCorrectionIndex(records:readonly CorrectionHeader[]){
  const entries=z.array(header).max(256).parse(records)
  return (input:CorrectionQuery,grants:()=>CorrectionAccess|null,
          read:(id:Digest)=>unknown)=>{
    const {scope,receiver,features,mode}=query.parse(input)
    const access=grants()
    if(!access || access.scope!==scope || access.receiver!==receiver) return null
    function authorized(view:CorrectionAccess|null,id:Digest){
      return !!view && view.scope===scope && view.receiver===receiver &&
        view.listed.has(id) && view.readable.has(id) && !view.withdrawn.has(id)
    }
    const slots=new Map<number,typeof entries[number]>()
    for(const item of entries){
      if(item.scope!==scope || !authorized(access,item.id as Digest)) continue
      if(mode==='private' && item.source!==receiver) continue
      if(mode==='fixed' && (item.cut!==0 || (item.source+8-receiver)%8>=4)) continue
      const slot=item.source*4+item.cut, prev=slots.get(slot)
      if(prev && (prev.id!==item.id || prev.features.some((x,i)=>x!==item.features[i]))) return null
      slots.set(slot,item)
    }
    if(new Set([...slots.values()].map(c=>c.id)).size!==slots.size) return null
    const rank=[...slots].map(([slot,item])=>({
      slot,item,distance:item.features.reduce((sum,x,i)=>sum+Math.abs(x-features[i]!),0),
    })).sort((a,b)=>a.distance-b.distance || a.slot-b.slot)
    let selected=rank.slice(0,4)
    if(mode==='diverse'){
      const own=rank.find(e=>e.item.source===receiver)
      if(!own) return null
      selected=[own]
      const used=new Set([receiver])
      for(const e of rank){
        if(used.has(e.item.source)) continue
        selected.push(e)
        used.add(e.item.source)
        if(selected.length===4) break
      }
    }
    if(selected.length!==4) return null
    const totals=[0,0,0,0]
    for(const {item} of selected){
      const {id,...info}=item
      if(!authorized(grants(),id as Digest)) return null
      const outcome=payoff.safeParse(read(id as Digest))
      if(!outcome.success || correctionDigest(info,outcome.data)!==id) return null
      for(const [i,x] of outcome.data.entries()) totals[i]=totals[i]!+x
    }
    const final=grants()
    if(!selected.every(e=>authorized(final,e.item.id as Digest))) return null
    const best=Math.max(...totals)
    return Object.freeze({
      action:best>400_000 ? totals.indexOf(best)+1 : 0,
      slots:Object.freeze(selected.map(e=>e.slot)),
      receipts:Object.freeze(selected.map(e=>e.item.id as Digest)),
    })
  }
}
