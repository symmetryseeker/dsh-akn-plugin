import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assessReviewFrontier as assess} from '../packages/evaluation/src/review-frontier.ts'

const arm=(id,gains,losses,reviews=0)=>({id,gains,losses,reviews})
const panel = (candidate,controls,opportunities=12,benefit=1,perReview=0)=>
  ({candidate,controls,opportunities,benefit,perReview,roster:controls.map(a=>a.id)})
const inside = (result,h,b)=>{
  const over = x=>BigInt(h)*BigInt(x.denominator)-BigInt(b)*BigInt(x.numerator)
  return result.possible && over(result.lowerExclusive)>0n &&
    (!result.upperExclusive || over(result.upperExclusive)<0n)
}

test('an interval can close on the loss side, gain side or a tied slope',()=>{
  const candidate=arm('X',4,2,2), controls=[arm('A',6,4),arm('B',1,1)]
  const x=assess(panel(candidate,controls))
  assert.deepEqual(x.lowerExclusive,{numerator:'1',denominator:'1',source:'A'})
  assert.deepEqual(x.upperExclusive,{numerator:'3',denominator:'1',source:'B'})
  assert.ok(inside(x,2,1))
  assert.ok(!inside(x,1,1) && !inside(x,3,1))
  assert.equal(assess(panel(candidate,controls,12,1,1)).possible,false)
  const tied=assess(panel(candidate,[arm('C',4,2)]))
  assert.deepEqual(tied.tiedSlopeBlockers,['C'])
  assert.equal(tied.possible,false)
  assert.equal(assess(panel(candidate,[arm('Y',2,4)])).upperExclusive,null)
})

test('roster and common-reference counts fail closed, large products stay exact',()=>{
  const q=panel(arm('X',4,2),[arm('A',3,4)])
  for(const x of [{roster:['A','B']},{roster:['X']},{roster:['A','A']},{controls:[...q.controls,...q.controls]},
    {candidate:arm('X',9,2)},{perReview:-1},{candidate:arm('X',0,1,13)},{benefit:0}]){
    assert.throws(()=>assess({...q,...x}))
  }
  const n=Number.MAX_SAFE_INTEGER
  const large=assess(panel(arm('X',n-1,1,n-1),[arm('A',0,0)],n,n,n-1))
  assert.ok(inside(large,n-2,n))
  assert.ok(!inside(large,n-1,n))
})

test('small paired panels agree exactly with direct integer accounting',()=>{
  let checks=0
  for(let g=0;g<=3;g++) for(let l=0;l<=3;l++)
    for(let a=0;a<=3;a++) for(let b=0;b<=3;b++)
      for(const cost of [0,1,3]) for(const benefit of [1,2,3]){
        const q=panel(arm('X',g,l,2),[arm('A',a,b,1),arm('B',b,a,3)],6,benefit,cost)
        const r=assess(q)
        for(let harm=1;harm<=12;harm++){
          const value=x=>benefit*x.gains-harm*x.losses-cost*x.reviews
          assert.equal(inside(r,harm,benefit),q.controls.every(x=>value(q.candidate)>value(x)))
          checks++
        }
      }
  assert.equal(checks,27648)
})
