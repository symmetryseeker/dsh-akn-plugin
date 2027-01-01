import { canonicalJson, sha256, type Digest } from '@aen/protocol'
import { z } from 'zod'

// Indices have meaning only under this exact local vocabulary. No expression,
// import, callable or queue supplied by a peer can enter the interpreter.
const version = 'aen.local.priority.v1'
const vocabulary: (readonly number[])[] = [Object.freeze([0,0,0,0,0])]
for (const a of [-1,0,2,4]) for (const b of [-4,0,4]) for (const c of [-8,-4,0])
  for (const d of [-2,0,2]) for (const e of [-4,0,4])
    if (a || b || c || d || e) vocabulary.push(Object.freeze([a,b,c,d,e]))

const rule = z.int().min(1).max(vocabulary.length-1)
const node = z.int().min(0).max(3)
const digest = z.string().regex(/^sha256:[0-9a-f]{64}$/)
const discovery = z.strictObject({
  kind:z.literal('discovery'),scope:digest,source:node,evidence:digest,
  rank:z.int().min(0).max(5),rule,
})
const relay = z.strictObject({kind:z.literal('relay'),scope:digest,source:node,parent:digest})
const card = z.discriminatedUnion('kind',[discovery,relay])
type Discovery = z.infer<typeof discovery>
export type PriorityCard = z.input<typeof card>

export function priorityCardDigest(input:PriorityCard):Digest {
  return sha256(canonicalJson([version,card.parse(input)]))
}

/** The calling host must bind the grants to this purpose, policy, receiver,
 * revision and time. A digest gives content integrity, never authentication. */
export interface PriorityGrants {
  scope:Digest
  receiver:number
  listed:ReadonlySet<Digest>
  readable:ReadonlySet<Digest>
  withdrawn:ReadonlySet<Digest>
}

export function priorityCoefficients(index:number) {
  return vocabulary[rule.parse(index)]!
}

/** Resolve only host-approved discoveries. Echoes never count as new skills.
 * Recheck the complete snapshot before reusing any previous selection. */
export function preparePriorityLibrary(records:readonly PriorityCard[], scope:Digest,
                                       receiver:number, grants:()=>PriorityGrants|null) {
  digest.parse(scope)
  node.parse(receiver)
  const registry=new Map<string,PriorityCard>()
  for(const record of z.array(card).max(4096).parse(records))
    registry.set(priorityCardDigest(record),record)

  function snapshot(){
    const access=grants()
    if(!access || access.scope!==scope || access.receiver!==receiver) return null
    const allowed=(id:string)=>access.readable.has(id as Digest) && !access.withdrawn.has(id as Digest)
    const resolved=new Map<string,Discovery>()
    for(const leaf of access.listed){
      const seen=new Set<string>()
      let key:string=leaf
      while(allowed(key) && !seen.has(key)){
        seen.add(key)
        const item=registry.get(key)
        if(!item || item.scope!==scope) break
        if(item.kind==='discovery'){
          if(allowed(item.evidence)) resolved.set(key,item)
          break
        }
        key=item.parent
      }
    }
    const pools=[0,1,2,3].map(r=>[...resolved.values()].filter(h=>h.source===r)
      .sort((a,b)=>a.rank-b.rank))
    for(const pool of pools){
      if(new Set(pool.map(h=>h.rank)).size!==pool.length ||
         new Set(pool.map(h=>h.rule)).size!==pool.length) return null
    }
    const own=pools[receiver]!
    if(own.length!==6) return null
    const mixed=own.slice(0,3)
    const known=new Set(own.map(c=>c.rule))
    for(let offset=1;offset<4;offset++){
      const extra=pools[(receiver+offset)%4]!.find(c=>!known.has(c.rule))
      if(extra){
        mixed.push(extra)
        known.add(extra.rule)
      }
    }
    const vacancies=6-mixed.length
    mixed.push(...own.slice(3,3+vacancies))
    const describe=(list:Discovery[])=>Object.freeze(list.map(c=>Object.freeze({
      rule:c.rule,source:c.source,origin:priorityCardDigest(c),
    })))
    return Object.freeze({personal:describe(own),mixed:describe(mixed)})
  }

  function reopen(origin:Digest){
    const current=snapshot()
    if(!current) return null
    const match=[...current.personal,...current.mixed].find(x=>x.origin===origin)
    return match ? priorityCoefficients(match.rule) : null
  }
  return Object.freeze({snapshot,reopen})
}
