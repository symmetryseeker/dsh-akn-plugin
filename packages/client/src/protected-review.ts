import {z} from 'zod'

const digest=z.string().regex(/^sha256:[a-f0-9]{64}$/)
const answer=z.int().min(0).max(31)
const slot=z.int().min(0).max(4)
const tag=z.strictObject({scope:digest,revision:digest,task:digest})
const choice=tag.extend({origins:z.array(digest).length(5),receiver:slot,
  peers:z.tuple([slot,slot]),mask:z.enum(['any','uncertain','disagree'])})
const item=tag.extend({item:digest})
const input=item.extend({original:answer,local:answer,nearest:answer,support:z.int().min(1).max(5)})
const receipt=item.extend({source:slot,view:z.int().min(1).max(2),answer})
const validation=tag.extend({rows:z.int().min(2).max(1000000),requests:z.int().nonnegative(),
  gains:z.int().nonnegative(),losses:z.int().nonnegative()})
export type ProtectedChoice=z.input<typeof choice>
export type ProtectedValidation=z.input<typeof validation>
export type ProtectedQuery=z.input<typeof input>
export type ProtectedReceipt=z.input<typeof receipt>
type Item=z.input<typeof item>

/** Utility in quarter units. Require mean - one standard error > 10,
 * including skipped examples. This is a screen, not a confidence guarantee. */
export function passesProtectedScreen(raw:ProtectedValidation) {
  const v=validation.parse(raw)
  if (v.requests>v.rows||v.gains+v.losses>v.requests) throw new Error('Invalid validation totals')
  const n=BigInt(v.rows),g=BigInt(v.gains),l=BigInt(v.losses),r=BigInt(v.requests)
  const sum=4000n*g-6000n*l-9n*r
  const squares=3991n**2n*g+6009n**2n*l+81n*(r-g-l)
  const delta=sum-40n*n
  return delta>0n&&delta**2n*(n-1n)>n*squares-sum**2n
}

/** Offline only. The trusted host binds the disjoint validation partition,
 * local policy and nominated peers to one revision and rechecks access.
 * No third opinion may displace an existing local revision of the first vote. */
export function prepareProtectedReview(plan:ProtectedChoice,proof:ProtectedValidation) {
  const p=choice.parse(plan),v=validation.parse(proof)
  if (v.scope!==p.scope||v.task!==p.task||v.revision!==p.revision||
      new Set(p.origins).size!==5||new Set([p.receiver,...p.peers]).size!==3)
    throw new Error('Invalid protected plan')
  const admitted=passesProtectedScreen(v),seen=new Set<string>()
  let retired=false,busy=false
  function decide(raw:ProtectedQuery,active:()=>Item|null,
                  read:(source:number,view:number)=>ProtectedReceipt) {
    if (retired||busy) throw new Error('Closed protected review')
    busy=true
    const q=input.parse(raw)
    const verify=(current:Item|null)=>{
      const s=item.parse(current)
      if (retired||s.scope!==p.scope||s.task!==p.task||s.revision!==p.revision||s.item!==q.item)
        throw new Error('Inactive protected review')
    }
    verify({scope:q.scope,revision:q.revision,task:q.task,item:q.item})
    if (seen.has(q.item)) throw new Error('Repeated protected item')
    seen.add(q.item)
    verify(active())
    const stop=q.original!==q.local?'preserved':!admitted?'unconfirmed':
      (p.mask==='uncertain'&&q.support>=4)||(p.mask==='disagree'&&q.nearest===q.original)?'filtered':null
    if (stop) {
      busy=false
      return Object.freeze({answer:q.local,reason:stop,reads:0})
    }
    const [x,y]=p.peers.map((source,i)=>{
      const r=receipt.parse(read(source,i+1))
      verify({scope:r.scope,revision:r.revision,task:r.task,item:r.item})
      if (r.source!==source||r.view!==i+1) throw new Error('Wrong protected receipt')
      verify(active())
      return r.answer
    })
    const replace=x===y&&x!==q.local
    busy=false
    return Object.freeze({answer:replace?x!:q.local,reason:replace?'consensus':'keep',reads:2})
  }
  return Object.freeze({admitted,decide,retire(){retired=true}})
}
