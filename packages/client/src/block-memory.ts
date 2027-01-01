import { z } from 'zod'

const key=z.string().min(1).max(256)
const cost=z.int().positive().max(1_000_000_000)
const target=z.strictObject({scope:key,task:key,features:z.array(z.int().min(-10000).max(10000)).length(8)})
const record=target.extend({
  rank:z.int().nonnegative().max(1000000), source:z.int().min(0).max(3),
  initial:cost, early:z.array(cost).length(3), terminal:z.array(cost).length(27),
})

export type BlockObservation = z.input<typeof record>
export type BlockPolicy = 'terminal'|'early'|'fixed'

/** A local snapshot of paired outcomes. The host first filters authorization,
 * revision and withdrawals. One task contributes at most one card per snapshot.
 * Indices are base three in the order adjacent, insertion, simultaneous repair. */
export function prepareBlockMemory(scope:string, raw:readonly BlockObservation[]) {
  key.parse(scope)
  const records=z.array(record).max(10000).parse(raw)
  const tasks=new Set(records.map(h=>h.task))
  if(tasks.size!==records.length || new Set(records.map(h=>h.rank)).size!==records.length ||
     records.some(h=>h.scope!==scope)) throw new Error('Duplicate or mixed workflow evidence')
  const cards=records.map(h=>{
    const scale=(t:number)=>BigInt(Math.floor((2_000_000*t+h.initial)/(2*h.initial)))
    return {features:h.features,early:h.early.map(scale),terminal:h.terminal.map(scale),
      ref:Object.freeze({rank:h.rank,source:h.source,task:h.task})}
  })
  function select(input:z.input<typeof target>,policy:BlockPolicy) {
    const q=target.parse(input)
    if(q.scope!==scope || tasks.has(q.task) ||
       (policy!=='terminal' && policy!=='fixed' && policy!=='early'))
      throw new Error('Unexpected workflow target')
    const ranked=cards.map(card=>({card,
      distance:card.features.reduce((s,x,i)=>s+Math.abs(x-q.features[i]!),0)}))
    ranked.sort((a,b)=>a.distance-b.distance || a.card.ref.rank-b.card.ref.rank)
    const subset=ranked.slice(0,policy==='fixed'?ranked.length:12)
    const evidence=Object.freeze(subset.map(x=>x.card.ref))
    if(!subset.length) return Object.freeze({index:null,evidence})
    const field=policy==='early'?'early':'terminal'
    const losses=subset[0]!.card[field].map((_,i)=>subset.reduce((s,x)=>s+x.card[field][i]!,0n))
    const best=losses.reduce((i,x,j)=>x<losses[i]!?j:i,0)
    return Object.freeze({index:field==='early'?13*best:best,evidence})
  }
  return Object.freeze({select})
}
