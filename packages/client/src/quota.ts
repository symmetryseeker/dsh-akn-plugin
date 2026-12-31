import {z} from 'zod'

const hash=z.string().regex(/^sha256:[a-f0-9]{64}$/)
const slot=z.int().min(0).max(4)
const answer=z.strictObject({label:z.int().min(0).max(1000000),
  surprise:z.int().min(0).max(10000000000)})
const history=z.strictObject({topic:slot,group:hash,
  matrix:z.array(z.array(answer.extend({hit:z.boolean()})).length(3)).length(5)})
const request=z.strictObject({scope:hash,item:hash,receiver:slot,trial:z.int().min(0).max(2),first:answer})
const plan=z.strictObject({scope:hash,origins:z.array(hash).length(5),
  train:z.array(history).min(1).max(5000),gate:z.array(history).min(1).max(5000),
  schedule:z.array(z.strictObject({topic:slot,group:hash,item:hash})).min(1).max(10000)})
export type QuotaPlan=z.input<typeof plan>
export type QuotaRequest=z.input<typeof request>
type Start=z.output<typeof answer>
type RecordRow=z.output<typeof history>
type Pair=readonly [number,number]
type Bin={sum:number,n:number}
const slots=[0,1,2,3,4],trials=[0,1,2]
const unit=1000000

function actions(i:number) {
  const pairs:Pair[]=[[i,i]]
  for (const j of slots) for (const k of slots) if (j!==k) pairs.push([j,k])
  return pairs.map(p=>Object.freeze(p))
}
function utility(r:RecordRow,i:number,j:number,[x,y]:Pair) {
  const a=r.matrix[i]![j]!,b=r.matrix[x]![(j+1)%3]!,c=r.matrix[y]![(j+2)%3]!
  return b.label!==c.label||a.hit===b.hit?0:b.hit?2:-3
}
function keys(j:number,v:Start) {
  const band=Number(v.surprise>=50000)+Number(v.surprise>=300000)
  return ['all','trial/'+j,'band/'+band,'answer/'+v.label+'/'+band]
}
function validate(r:RecordRow) {
  const match=new Map<number,boolean>()
  for (const row of r.matrix) for (const x of row) {
    if (match.has(x.label)&&match.get(x.label)!==x.hit) throw new Error('Contradictory quota grade')
    match.set(x.label,x.hit)
  }
}

function fit(train:RecordRow[],gate:RecordRow[],i:number) {
  const pairs=actions(i)
  const peers=slots.filter(k=>k!==i).map(k=>({k,hits:train.reduce((s,r)=>
    s+r.matrix[k]!.filter(x=>x.hit).length,0)})).sort((a,b)=>b.hits-a.hits||a.k-b.k)
  const shared=Object.freeze([peers[0]!.k,peers[1]!.k] as const)
  const mixed=Object.freeze([i,peers[0]!.k] as const)
  const bins=pairs.map(()=>new Map<string,Bin>())
  for (const row of train) for (const j of trials) {
    const base=utility(row,i,j,pairs[0]!)
    const levels=keys(j,row.matrix[i]![j]!)
    for (const [a,pair] of pairs.entries()) {
      const diff=utility(row,i,j,pair)-base
      for (const key of levels) {
        const table=bins[a]!,b=table.get(key)??{n:0,sum:0}
        b.n++
        b.sum+=diff
        table.set(key,b)
      }
    }
  }
  function select(levels:string[]) {
    let best=0,max=0
    for (const [a,table] of bins.entries()) {
      let value=0
      for (const [h,key] of levels.entries()) {
        const cell=table.get(key)??{n:0,sum:0}
        const mass=[60,48,72,48][h]!
        value=Math.round((cell.sum*unit+mass*value)/(cell.n+mass))
      }
      if (value>max) {max=value;best=a}
    }
    return pairs[best]!
  }
  const fixed=select(['all'])
  const audit=new Map<string,Bin>()
  for (const row of gate) {
    const b=audit.get(row.group)??{n:0,sum:0}
    for (const j of trials) {
      const proposal=select(keys(j,row.matrix[i]![j]!))
      b.sum+=utility(row,i,j,proposal)-utility(row,i,j,pairs[0]!)
      b.n++
    }
    audit.set(row.group,b)
  }
  // Independent admission split. This one-SE heuristic is not a safety guarantee.
  const diffs=Array.from(audit.values(),b=>Math.round(b.sum*unit/b.n))
  const n=diffs.length,total=diffs.reduce((a,b)=>a+b,0)
  const squares=diffs.reduce((s,x)=>s+BigInt(x)**2n,0n)
  const allowed=n>=20&&total>0&&BigInt(total)**2n>squares
  return {allowed,decide(j:number,v:Start) {
    const proposed=select(keys(j,v))
    return Object.freeze({V:pairs[0]!,U:shared,M:mixed,F:fixed,N:proposed,A:allowed?proposed:pairs[0]!})
  }}
}

/** Offline only. The host supplies the authorized first answer and must fetch
 * exactly the committed two follow-ups. This allocator never sees them. */
export function prepareQuotaReview(input:QuotaPlan) {
  const p=plan.parse(input)
  const past=new Set(p.train.map(r=>r.group)),gate=new Set(p.gate.map(r=>r.group))
  if (new Set(p.origins).size!==5||p.gate.some(r=>past.has(r.group))||
      p.schedule.some(r=>past.has(r.group)||gate.has(r.group))||
      new Set(p.schedule.map(r=>r.item)).size!==p.schedule.length)
    throw new Error('Overlapping quota cohorts')
  for (const r of [...p.train,...p.gate]) validate(r)
  const topics=new Set(p.schedule.map(r=>r.topic))
  const rules=slots.map(t=>{
    const train=p.train.filter(r=>r.topic===t),audit=p.gate.filter(r=>r.topic===t)
    if (topics.has(t)&&(!train.length||!audit.length)) throw new Error('Missing quota evidence')
    return topics.has(t)?slots.map(i=>fit(train,audit,i)):[]
  })
  const admitted=Object.freeze(rules.map(rows=>Object.freeze(rows.map(r=>r.allowed))))
  let cursor=0,closed=false
  function next(active:string|null,raw:QuotaRequest) {
    if (closed) throw new Error('Closed quota review')
    closed=true
    if (p.scope!==active) throw new Error('Inactive quota scope')
    const r=request.parse(raw),target=p.schedule[Math.floor(cursor/15)]
    if (r.scope!==p.scope||!target||target.item!==r.item||r.trial!==cursor%3||
        r.receiver!==Math.floor(cursor%15/3)) throw new Error('Misbound quota request')
    const result=rules[target.topic]![r.receiver]!.decide(r.trial,r.first)
    cursor++
    closed=cursor===p.schedule.length*15
    return result
  }
  return Object.freeze({admitted,next,retire(){closed=true}})
}
