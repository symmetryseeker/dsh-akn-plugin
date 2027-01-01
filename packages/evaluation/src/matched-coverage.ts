import {z} from 'zod'

const group=z.strictObject({score:z.int(),size:z.int().min(1).max(1_000_000)})
const panel=z.strictObject({quota:z.int().min(0),groups:z.array(group).max(100_000)})
export type CoveragePanel=z.input<typeof panel>

/** Offline matched-coverage allocation, separately for each fixed block.
 * Include only eligible candidates. Each tied score receives a shared exact
 * inclusion fraction. No labels or post-acceptance observations are inputs. */
export function matchAnswerCoverage(raw:CoveragePanel) {
  const p=panel.parse(raw)
  const sizes=new Map<number,number>()
  for(const {score,size} of p.groups) sizes.set(score,(sizes.get(score)??0)+size)
  let left=p.quota
  const allocations=new Map<number,Readonly<{take:number,total:number}>>()
  for(const [score,total] of [...sizes.entries()].sort((a,b)=>b[0]-a[0])) {
    const take=Math.min(left,total)
    allocations.set(score,Object.freeze({take,total}))
    left-=take
  }
  if(left!==0) throw new Error('Quota exceeds eligible candidates')
  return Object.freeze(p.groups.map(g=>allocations.get(g.score)!))
}
