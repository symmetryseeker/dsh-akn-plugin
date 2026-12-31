import {z} from 'zod'

const digest=z.string().regex(/^sha256:[0-9a-f]{64}$/)
const slot=z.int().min(0).max(4)
const vote=z.strictObject({source:slot,prompt:z.int().min(0).max(2),answer:z.int().min(0).max(255)})
const plan=z.strictObject({scope:digest,revision:digest,origins:z.array(digest).length(5)})
const request=z.strictObject({scope:digest,revision:digest,task:digest,
  kind:z.enum(['common','mixed','private']),votes:z.tuple([vote,vote,vote])})
export type DissentPlan=z.input<typeof plan>
export type DissentRequest=z.input<typeof request>
export type DissentCheck=(task:string,answer:number)=>'refuted'|'possible'|'unknown'

/** Offline three-answer review. The host authenticates the votes, binds the
 * verifier to the revision and rechecks access before using any selection.
 * A source cannot provide its own verdict. Passing a check is not proof. */
export function prepareDissentReview(input:DissentPlan,check:DissentCheck) {
  const p=plan.parse(input)
  if (new Set(p.origins).size!==5) throw new Error('Repeated dissent origin')
  let closed=false,retired=false
  function decide(active:string|null,raw:DissentRequest) {
    if (closed||retired) throw new Error('Closed dissent review')
    closed=true
    const r=request.parse(raw)
    if (active!==p.scope||r.scope!==p.scope||r.revision!==p.revision)
      throw new Error('Inactive dissent scope or revision')
    const distinct=new Set(r.votes.map(v=>v.source)).size
    if (distinct!==(r.kind==='private'?1:3)||
        r.votes.some((v,i)=>v.prompt!==(r.kind==='common'?0:i)))
      throw new Error('Invalid dissent sources or prompts')
    const [first,x,y]=r.votes.map(v=>v.answer)
    const majority=x===y&&x!==first?1:0
    const verdicts=new Map<number,ReturnType<DissentCheck>>()
    for (const v of r.votes) if (!verdicts.has(v.answer)) {
      const status=check(r.task,v.answer)
      if (!['refuted','possible','unknown'].includes(status)) throw new Error('Invalid dissent check')
      verdicts.set(v.answer,status)
    }
    if (retired) throw new Error('Retired dissent review')
    const status=r.votes.map(v=>verdicts.get(v.answer)!)
    const reject=status.map(x=>x==='refuted')
    const unknown=status.includes('unknown')
    const veto=!unknown&&reject[0]&&majority===1&&!reject[1]?1:0
    const unique=!unknown&&reject[0]&&reject[1]!==reject[2]
    const chosen=unique?(reject[1]?2:1):veto
    const reason=unknown?'unverified':unique?'single-survivor':veto?'agreement':
      reject[0]?'unresolved':'keep'
    closed=false
    return Object.freeze({majority,veto,chosen,reason,refuted:Object.freeze(reject)})
  }
  return Object.freeze({decide,retire(){retired=true}})
}
