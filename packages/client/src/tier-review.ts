import {z} from 'zod'
import {prepareQuotaReview,type QuotaPlan,type QuotaRequest} from './quota.js'

type Row=QuotaPlan['gate'][number]
type Pair=readonly [number,number]
type Evidence={gold:boolean,full:number,limited:number}
const key=(i:number,label:number,surprise:number)=>
  6*i+2*Math.min(label,2)+Number(surprise>=300000)

function value(row:Row,i:number,j:number,[x,y]:Pair) {
  const a=row.matrix[i]![j]!,b=row.matrix[x]![(j+1)%3]!,c=row.matrix[y]![(j+2)%3]!
  const end=b.label===c.label?b:a
  return a.hit===end.hit?0:end.hit?1000:-1500
}

// One observation per held-out comment in each first-answer stratum.
// Store utility in sixths to make one-, two- and three-start averages exact.
function tier(rows:Evidence[]) {
  const classes=[rows.filter(r=>!r.gold),rows.filter(r=>r.gold)]
  function clear(values:number[]) {
    const sum=values.reduce((s,x)=>s+x,0)
    return sum>0 && sum*sum>values.reduce((s,x)=>s+x*x,0)
  }
  const blocked=(mode:'full'|'limited')=>classes.some(part=>
    part.length>=5&&clear(part.map(r=>-60-r[mode])))
  if (rows.length>=20 && classes.every(xs=>xs.length>=5) &&
      clear(rows.map(r=>r.full-60)) && !blocked('full')) return 2
  if (rows.length>=10 && rows.reduce((s,r)=>s+r.limited,0)>=0 &&
      !blocked('limited')) return 1
  return 0
}

/** Offline binary review. Label 0 means False, label 1 means True.
 * Quotas control how many peers can be used, never access rights.
 * The host binds the history and candidate revisions to the active scope. */
export function prepareTierReview(input:QuotaPlan,gateGold:boolean[]) {
  const main=prepareQuotaReview(input)
  const gold=z.array(z.boolean()).length(input.gate.length).parse(gateGold)
  const records=[...input.train,...input.gate,...input.schedule]
  if (gold.length<2 || records.some(r=>r.topic!==0) ||
      new Set(records.map(r=>r.group)).size!==records.length)
    throw new Error('Tier review requires disjoint single-topic comments')
  for (const [k,row] of input.gate.entries()) for (const votes of row.matrix)
    for (const v of votes) if (v.hit!==(v.label===Number(gold[k])))
      throw new Error('Mismatched admission outcome')

  const byCell=Array.from({length:30},():Evidence[]=>[])
  // The previous allocator enforces train/gate/query separation. Audit each
  // half using the other as its gate. N, M and V only depend on training.
  for (const fold of [0,1]) {
    const sample=input.gate.filter((_,k)=>k%2===fold)
    const replay=prepareQuotaReview({...input,gate:input.gate.filter((_,k)=>k%2!==fold),
      schedule:sample.map(r=>({item:r.group,group:r.group,topic:0}))})
    for (const [n,row] of sample.entries()) for (const [i,answers] of row.matrix.entries()) {
      const cells=new Map<number,{full:number,limited:number,count:number}>()
      for (const [j,{label,surprise}] of answers.entries()) {
        const a=replay.next(input.scope,{scope:input.scope,item:row.group,
          receiver:i,trial:j,first:{label,surprise}})
        const k=key(i,label,surprise)
        const totals=cells.get(k)??{full:0,limited:0,count:0}
        const base=value(row,i,j,a.V)
        totals.full+=value(row,i,j,a.N)-base
        totals.limited+=value(row,i,j,a.M)-base
        totals.count++
        cells.set(k,totals)
      }
      for (const [k,b] of cells) byCell[k]!.push({gold:gold[2*n+fold]!,
        full:6*b.full/b.count,limited:6*b.limited/b.count})
    }
    replay.retire()
  }
  const caps=Object.freeze(byCell.map(tier))
  const support=Object.freeze(byCell.map(xs=>xs.length))
  function next(active:string|null,r:QuotaRequest) {
    const a=main.next(active,r)
    const cap=caps[key(r.receiver,r.first.label,r.first.surprise)]!
    return Object.freeze({...a,cap,B:cap===2?a.N:a.V,T:cap===2?a.N:cap===1?a.M:a.V})
  }
  return Object.freeze({next,retire:main.retire,caps,support,admitted:main.admitted})
}
