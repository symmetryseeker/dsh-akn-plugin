import {z} from 'zod'

const digest=z.string().regex(/^sha256:[0-9a-f]{64}$/)
const grade=z.int().min(0).max(1000000)
const scores=z.array(grade).length(5)
const response=z.strictObject({
  words:z.array(z.int().min(0).max(65535)).max(512),
  span:z.boolean(),echo:z.boolean(),unknown:z.boolean(),
  supported:z.int().min(0).max(512),
}).refine(r=>r.supported<=new Set(r.words).size &&
  (!r.span || (r.words.length>0 && r.supported===new Set(r.words).size)) &&
  (!r.echo || r.words.length>0))
const panel=z.array(response).length(5)
const group=z.strictObject({article:digest,items:z.array(z.strictObject({
  answers:panel,scores,
})).min(1).max(100)})
const setup=z.strictObject({
  scope:digest,origins:z.array(digest).length(5),
  ranking:z.array(z.strictObject({article:digest,grades:z.array(scores).min(1).max(100)})).min(1).max(5000),
  calibration:z.array(group).min(1).max(5000),
  schedule:z.array(z.strictObject({article:digest,task:digest})).min(1).max(50000),
})
const query=z.strictObject({scope:digest,origins:z.array(digest).length(5),
  article:digest,task:digest,answers:panel})
export type AdoptionPlan=z.input<typeof setup>
export type AdoptionRequest=z.input<typeof query>
type Panel=z.output<typeof panel>
const slots=[0,1,2,3,4]
const sum=(xs:number[])=>xs.reduce((a,b)=>a+b,0)
const dot=(x:number[],y:number[])=>sum(x.map((a,i)=>a*y[i]!))
const unit=1000000

function agreement(a:Set<number>,b:Set<number>) {
  let shared=0
  for (const word of a) if (b.has(word)) shared++
  return !a.size&&!b.size?unit:Math.round(2*unit*shared/(a.size+b.size))
}

// Fit regularized least squares without exposing an evaluation score.
function ridge(examples:{x:number[],value:number,weight:number}[],dim:number) {
  const matrix=Array.from({length:dim},(_,i)=>Array.from({length:dim+1},(_,j)=>
    (i===j?4:0)+sum(examples.map(r=>r.weight*r.x[i]!*(j===dim?r.value:r.x[j]!)))))
  // The diagonal penalty makes the normal matrix positive definite.
  for (let i=0;i<dim;i++) {
    const pivot=matrix[i]!,scale=pivot[i]!
    if (!(scale>0)) throw new Error('Invalid adoption calibration')
    for (let j=i;j<=dim;j++) pivot[j]=pivot[j]!/scale
    for (let k=0;k<dim;k++) if (i!==k) {
      const row=matrix[k]!,factor=row[i]!
      for (let j=i;j<=dim;j++) row[j]=row[j]!-factor*pivot[j]!
    }
  }
  return matrix.map(row=>row[dim]!)
}

/** Shadow evaluation only. The host validates authority, source revisions,
 * extracted passage evidence and the independent article partition. */
export function prepareAnswerAdoption(raw:AdoptionPlan) {
  const p=setup.parse(raw)
  const articles=[...p.ranking,...p.calibration].map(g=>g.article)
  const used=new Set(articles)
  if (used.size!==articles.length || new Set(p.origins).size!==5 ||
      p.schedule.some(x=>used.has(x.article)) ||
      new Set(p.schedule.map(x=>x.task)).size!==p.schedule.length)
    throw new Error('Invalid adoption partition')
  const fit=p.ranking.flatMap(r=>r.grades)
  const totals=slots.map(i=>sum(fit.map(row=>row[i]!)))
  const order=slots.slice().sort((i,j)=>totals[j]!-totals[i]!||i-j)
  const anchor=order[0]!
  const weights=totals.map(s=>1+Math.round(s/(1000*fit.length)))

  function features(answers:Panel) {
    const sets=answers.map(r=>new Set(r.words))
    const dice=sets.map(a=>sets.map(b=>agreement(a,b)))
    const strength=dice.map(row=>dot(row,weights))
    const first=(values:number[])=>order.find(i=>values[i]===Math.max(...values))!
    const proposal=first(strength)
    const equal=first(dice.map(sum))
    const near=(i:number)=>slots.filter(j=>j!==proposal && j!==anchor && dice[i]![j]!>=500000).length
    const base=[1,(strength[proposal]!-strength[anchor]!)/(unit*sum(weights)),
      dice[anchor]![proposal]!/unit,(near(proposal)-near(anchor))/3,
      (weights[proposal]!-weights[anchor]!)/1000]
    const properties=(i:number)=>{
      const r=answers[i]!
      return [Number(r.span),Number(r.echo),Number(r.unknown),Number(!r.words.length),
        Math.min(r.words.length/20,1),r.supported/Math.max(1,sets[i]!.size)]
    }
    const full=[...base,...properties(proposal),...properties(anchor)]
    const viable=(i:number)=>answers[i]!.unknown || (answers[i]!.span && !answers[i]!.echo)
    const fixed=viable(proposal)&&(!viable(anchor)||near(proposal)>near(anchor))
    return {proposal,equal,base,full,fixed}
  }

  const examples=p.calibration.flatMap(g=>g.items.flatMap(r=>{
    const {full,proposal}=features(r.answers)
    if (proposal===anchor) return []
    const delta=r.scores[proposal]!-r.scores[anchor]!
    return [{x:full,value:delta*(delta>=0?2:3)/2000,weight:1/g.items.length}]
  }))
  const lean=ridge(examples,5),complete=ridge(examples,17)
  const summary=Object.freeze({order:Object.freeze(order),weights:Object.freeze(weights),
    examples:examples.length,lean:Object.freeze(lean.slice()),complete:Object.freeze(complete.slice())})
  let cursor=0,closed=false
  function decide(active:string|null,raw:AdoptionRequest) {
    if (closed) throw new Error('Adoption review closed')
    closed=true
    if (active!==p.scope) throw new Error('Inactive adoption scope')
    const q=query.parse(raw),expected=p.schedule[cursor++]
    if (!expected || expected.article!==q.article || expected.task!==q.task || q.scope!==p.scope ||
        q.origins.some((s,i)=>p.origins[i]!==s)) throw new Error('Misbound adoption request')
    const {proposal,equal,base,full,fixed}=features(q.answers)
    const estimate=(x:number[],b:number[])=>proposal===anchor?0:Math.round(dot(x,b)*1000)
    const benefit=estimate(full,complete),votes=estimate(base,lean)
    const accept=(flag:boolean)=>flag?proposal:anchor
    closed=cursor===p.schedule.length
    return Object.freeze({anchor,proposal,equal,benefit,votes,fixed:accept(fixed),
      lean:accept(votes>0),selected:accept(benefit>0)})
  }
  return Object.freeze({summary,decide,retire(){closed=true}})
}
