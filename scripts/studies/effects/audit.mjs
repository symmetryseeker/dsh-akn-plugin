// Algebraic sensitivity of the registered contrasts, not a new selection rule.
import { readFileSync,writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { assessReviewFrontier } from '../../../packages/evaluation/src/review-frontier.ts'

const file=name=>new URL(name,import.meta.url)
const result=JSON.parse(readFileSync(file('summary.json')))
const stats={}
for(const [name,d] of Object.entries({network:result.network,...result.domains})){
  const arm=id=>({id,gains:d.arms[id].gains,losses:d.arms[id].losses,reviews:id==='T'?d.checks:0})
  const evaluate=ids=>assessReviewFrontier({opportunities:d.windows,roster:ids,
    candidate:arm('T'),controls:ids.map(arm),benefit:1,perReview:0})
  stats[name]={againstDS:evaluate(['D','S']),againstN:evaluate(['N'])}
  // Recompute the signed margins directly on the archived strata.
  assert.equal(d.extraValue,d.reasons.matched.gains-2*d.reasons.matched.losses)
  assert.equal(d.checks,d.reasons.matched.windows+d.reasons.unmatched.windows)
  for(const x of ['D','S','N']){
    const c=arm('T'), b=arm(x), r=evaluate([x])
    for(let price=1;price<=100;price++){
      const excess=v=>price*Number(v.denominator)-10*Number(v.numerator)
      const inside=r.possible && excess(r.lowerExclusive)>0 &&
        (!r.upperExclusive || excess(r.upperExclusive)<0)
      assert.equal(inside,10*(c.gains-b.gains)>price*(c.losses-b.losses))
    }
  }
}
if(process.argv.includes('--check')) assert.deepEqual(stats,JSON.parse(readFileSync(file('frontiers.json'))))
else writeFileSync(file('frontiers.json'),JSON.stringify(stats,null,2)+'\n')
console.log(stats.network)
