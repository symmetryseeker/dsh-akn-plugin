import {z} from 'zod'
import {prepareViewReview,type ViewReport,type ViewReviewPlan} from './view-review.js'

const digest=z.string().regex(/^sha256:[0-9a-f]{64}$/)
const admission=z.strictObject({
  items:z.array(digest).min(1).max(4096),
  receivers:z.int().min(1).max(256)
})
type Review=ReturnType<typeof prepareViewReview>
type Args=Parameters<Review['decide']>

// Conditional discordant wins under the utility null have probability <= 3/5.
// Compute the exact tail with integers, including the Bonferroni correction.
function permits(wins:number,losses:number,receivers:number) {
  const n=wins+losses
  let term=3n**BigInt(n),tail=term
  for(let i=n;i>wins;i--) {
    term=term*BigInt(2*i)/BigInt(3*(n-i+1))
    tail+=term
  }
  return tail*BigInt(20*receivers)<=5n**BigInt(n)
}

/** The trusted host fixes disjoint admission items, verifies ground truth,
 * authorizes every read and supplies the complete family size before replay.
 * Both policies use the same validated messages. A refusal keeps equal votes.
 * The statistical interpretation additionally requires independent iid cases. */
export function prepareAdmittedReview(raw:ViewReviewPlan,history:z.input<typeof admission>) {
  const plan=structuredClone(raw)
  const base=prepareViewReview(plan)
  const {items,receivers}=admission.parse(history)
  const reserved=new Set(items)
  if(reserved.size!==items.length) throw new Error('Repeated admission item')
  const label=z.int().min(0).max(plan.size-1)
  let count=0,wins=0,losses=0,delta=0,weighted=false
  let phase:'history'|'sealed'|'retired'='history'
  let busy=false
  function compare([local,active,read]:Args) {
    const copy=structuredClone(local)
    const reports=[copy]
    const trial=base.decide(copy,active,(o,m)=>{
      const report=structuredClone(read(o,m))
      reports.push(report)
      return report
    })
    const units=copy.units.map((_,c)=>reports.reduce((s,r)=>s+r.units[c]!,0))
    const top=units.indexOf(Math.max(...units))
    const original=trial.original
    const equal=2*units[top]!>3*units[original]!?top:original
    return {original,equal,candidate:trial.answer,reads:trial.reads}
  }
  function observe(truth:number,...args:Args) {
    if(busy||phase!=='history'||count>=items.length) throw new Error('Closed admission')
    busy=true
    label.parse(truth)
    const local:ViewReport=structuredClone(args[0])
    if(local.item!==items[count]) throw new Error('Unexpected admission item')
    const {original,equal,candidate}=compare([local,args[1],args[2]])
    if(candidate!==equal) {
      const value=truth===original?1500:1000
      if(candidate===truth) { wins++; delta+=value }
      if(equal===truth) { losses++; delta-=value }
    }
    count++
    busy=false
  }
  function seal() {
    if(busy||phase!=='history'||count!==items.length) throw new Error('Incomplete or closed admission')
    weighted=delta>10*count&&permits(wins,losses,receivers)
    phase='sealed'
    return Object.freeze({count,wins,losses,delta,weighted})
  }
  function decide(...args:Args) {
    if(busy||phase!=='sealed') throw new Error('Inactive review')
    busy=true
    const local=structuredClone(args[0])
    if(reserved.has(local.item)) throw new Error('Admission leakage')
    const trial=compare([local,args[1],args[2]])
    busy=false
    return Object.freeze({...trial,weighted,answer:weighted?trial.candidate:trial.equal})
  }
  return Object.freeze({observe,seal,decide,retire(){phase='retired';base.retire()}})
}
