import {z} from 'zod'

const digest=z.string().regex(/^sha256:[0-9a-f]{64}$/)
const slot=z.int().min(0).max(4)
const topic=z.int().min(0).max(9)
const answer=z.strictObject({source:slot,label:z.int().min(0).max(24),
  surprise:z.int().min(0).max(10000000000)})
const marked=answer.extend({hit:z.boolean()})
const record=z.strictObject({topic,entity:digest,matrix:z.array(z.array(marked).length(5)).length(5)})
const setup=z.strictObject({
  scope:digest,origins:z.array(digest).length(5),
  fit:z.array(record).min(1).max(5000),
  schedule:z.array(z.strictObject({entity:digest,task:digest,topic})).min(1).max(50000),
})
const inquiry=z.strictObject({scope:digest,task:digest,entity:digest,topic,
  step:z.int().min(0).max(9),answers:z.array(answer).length(5)})
export type SourceReviewPlan=z.input<typeof setup>
export type SourceReviewRequest=z.input<typeof inquiry>
type Vote=z.output<typeof answer>
type Counts={n:number,hits:number}
const ids=[0,1,2,3,4]
const unit=1000000
const band=(v:Vote)=>[1,2,4,8,16].filter(k=>v.surprise>=k*unit).length
const support=(xs:Vote[],v:Vote)=>xs.filter(x=>x.label===v.label).length

function evidence(xs:Vote[],t:number) {
  return xs.map(v=>{
    const count=support(xs,v),b=band(v)
    const cell=b*3+Math.min(3,count)-1
    // A directed pair distinguishes the receiving model from the provider.
    const pairPart=v.source*6+Math.floor(b/2)*2+Number(count>1)
    return {count,keys:[cell,cell*10+t,(cell*10+t)*5+v.source],pairPart}
  })
}

type Context=ReturnType<typeof evidence>[number]
const pairKey=(from:Context,to:Context)=>30*from.pairPart+to.pairPart

/** Offline, single-revision trial. Each call reveals exactly five labels
 * and generation scores, never a grade or any other panel. The host checks
 * provenance, permissions, prompt matching and the committed permutation. */
export function prepareSourceReview(input:SourceReviewPlan) {
  const p=setup.parse(input)
  const past=new Set(p.fit.map(r=>r.entity))
  if (new Set(p.origins).size!==5 || past.size!==p.fit.length ||
      new Set(p.schedule.map(r=>r.task)).size!==p.schedule.length ||
      p.schedule.some(r=>past.has(r.entity))) throw new Error('Invalid source cohort')
  const bins=[new Map<number,Counts>(),new Map<number,Counts>(),new Map<number,Counts>()]
  const pairs=new Map<number,{n:number,total:number}>()
  const topics=new Set<number>()
  for (const r of p.fit) {
    topics.add(r.topic)
    const hitByLabel=new Map<number,boolean>()
    for (const [i,row] of r.matrix.entries()) for (const v of row) {
      if (v.source!==i || (hitByLabel.has(v.label)&&hitByLabel.get(v.label)!==v.hit))
        throw new Error('Inconsistent calibration')
      hitByLabel.set(v.label,v.hit)
    }
    // Every calibration draw occurs in one private and one mixed panel.
    // Smoothing counts these as two half observations.
    const views=[...r.matrix,...ids.map(j=>r.matrix.map(row=>row[j]!))]
    for (const xs of views) {
      const features=evidence(xs,r.topic)
      for (const [i,x] of xs.entries()) {
        const f=features[i]!
        for (const [k,key] of f.keys.entries()) {
          const table=bins[k]!,cell=table.get(key)??{n:0,hits:0}
          cell.n++
          cell.hits+=Number(x.hit)
          table.set(key,cell)
        }
        for (const [j,y] of xs.entries()) if (x.label!==y.label) {
          const key=pairKey(f,features[j]!)
          const cell=pairs.get(key)??{n:0,total:0}
          cell.n++
          cell.total+=x.hit===y.hit?0:y.hit?2:-3
          pairs.set(key,cell)
        }
      }
    }
  }
  if (p.schedule.some(r=>!topics.has(r.topic))) throw new Error('Uncalibrated topic')

  function reliability(f:Context) {
    let q=unit/2
    for (const [k,key] of f.keys.entries()) {
      const {n,hits}=bins[k]!.get(key)??{n:0,hits:0}
      const mass=[4,48,24][k]!
      q=Math.round((unit*hits+mass*q)/(n+mass))
    }
    return q
  }

  let cursor=0,closed=false
  function next(active:string|null,raw:SourceReviewRequest) {
    if (closed) throw new Error('Closed source review')
    closed=true
    if (active!==p.scope) throw new Error('Inactive source review')
    const r=inquiry.parse(raw),target=p.schedule[Math.floor(cursor/10)]
    const xs=r.answers
    if (!target || r.scope!==p.scope || r.step!==cursor%10 || r.task!==target.task ||
        r.entity!==target.entity || r.topic!==target.topic ||
        xs.some((x,i)=>x.source!==(r.step<5?r.step:i))) throw new Error('Misbound source panel')
    const f=evidence(xs,r.topic),q=f.map(reliability)
    const byQuality=ids.slice().sort((i,j)=>q[j]!-q[i]!||xs[i]!.surprise-xs[j]!.surprise||i-j)
    const common=byQuality[0]!
    const decisions=ids.map(i=>{
      const value=(j:number)=>{
        if (xs[i]!.label===xs[j]!.label) return 0
        const cell=pairs.get(pairKey(f[i]!,f[j]!))??{n:0,total:0}
        // For multiple valid aliases, 2p(new)-3p(old) omits the nonnegative
        // joint-success term. Shrink the directed empirical utility to it.
        return Math.round((unit*cell.total+64*(2*q[j]!-3*q[i]!))/(cell.n+64))
      }
      const priority=xs.map((_,j)=>value(j))
      let selected=i
      for (const j of byQuality) if (priority[j]!>priority[selected]!) selected=j
      return Object.freeze({selected,common:priority[common]!>0?common:i,
        marginal:2*q[common]!>3*q[i]! && xs[common]!.label!==xs[i]!.label?common:i,
        priority:Object.freeze(priority)})
    })
    cursor++
    closed=cursor===p.schedule.length*10
    return Object.freeze({common,decisions:Object.freeze(decisions),quality:Object.freeze(q)})
  }
  return Object.freeze({next,retire(){closed=true}})
}
