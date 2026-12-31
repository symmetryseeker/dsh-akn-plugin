import {z} from 'zod'

const digest=z.string().regex(/^sha256:[0-9a-f]{64}$/)
const idx=z.int().min(0).max(4)
const plan=z.strictObject({
  scope:digest,task:digest,origins:z.array(digest).length(5),
  weights:z.array(z.int().min(1).max(1001)).length(5),
  order:z.array(idx).length(5),mode:z.enum(['all','identical','coordinate']),
})
const receipt=z.strictObject({
  scope:digest,task:digest,index:idx,origin:digest,
  tokens:z.array(z.int().min(0).max(65535)).max(4096),
})
export type TokenReviewPlan=z.input<typeof plan>
export type TokenReviewReceipt=z.input<typeof receipt>

type Entry={index:number,weight:number,words:Set<number>}
function distance(a:Set<number>,b:Set<number>) {
  let d=a.size+b.size
  for (const word of a) if (b.has(word)) d-=2
  return d
}

function winner(rows:Entry[]) {
  const cost=(x:Entry)=>rows.reduce((s,y)=>s+y.weight*distance(x.words,y.words),0)
  let best=rows[0]!,low=cost(best)
  for (const row of rows.slice(1)) {
    const d=cost(row)
    if (d<low) {best=row;low=d}
  }
  return best
}

// Each unseen source could disagree at every coordinate. If the current
// winner already has at least half the TOTAL weight on its side at each
// token, its completed loss cannot exceed that of any answer, even a new
// one. Ties prefer earlier receipts. Include words not seen yet as well.
function certified(rows:Entry[],candidate:Entry,total:number,mode:TokenReviewPlan['mode']) {
  if (mode==='all') return false
  const seen=rows.reduce((s,x)=>s+x.weight,0)
  if (seen*2<total) return false
  // An earlier candidate would win an exact tie. Giving all remaining
  // weight to that candidate realizes its largest possible advantage.
  for (const earlier of rows) {
    if (earlier===candidate) break
    const gap=rows.reduce((s,x)=>s+x.weight*(distance(x.words,earlier.words)-
      distance(x.words,candidate.words)),0)
    if (gap<=(total-seen)*distance(earlier.words,candidate.words)) return false
  }
  if (mode==='identical') {
    return rows.reduce((s,x)=>s+(distance(x.words,candidate.words)===0?x.weight:0),0)*2>=total
  }
  const mass=new Map<number,number>()
  for (const row of rows) for (const word of row.words)
    mass.set(word,(mass.get(word)??0)+row.weight)
  for (const [word,yes] of mass) {
    if (2*(candidate.words.has(word)?yes:seen-yes)<total) return false
  }
  return true
}

/** Offline answer-index selection. The host authenticates revisions and
 * authorization, and must map the same word to the same ID within a task.
 * No grades, model text, or unanswered requests are used by the selector. */
export function prepareTokenReview(raw:TokenReviewPlan) {
  const p=plan.parse(raw)
  if (new Set(p.origins).size!==5 || new Set(p.order).size!==5)
    throw new Error('Repeated token-review source')
  const total=p.weights.reduce((s,x)=>s+x,0)
  const rows:Entry[]=[]
  let closed=false
  function advance(active:string|null,packet:TokenReviewReceipt|null) {
    if (closed) throw new Error('Token review ended')
    closed=true
    if (active!==p.scope) throw new Error('Expired token-review scope')
    if (!started) {
      if (packet!==null) throw new Error('Unsolicited token receipt')
      started=true
    } else {
      const r=receipt.parse(packet)
      const i=p.order[rows.length]!
      if (r.scope!==p.scope || r.task!==p.task || r.index!==i || r.origin!==p.origins[i])
        throw new Error('Incorrect token-review receipt')
      const words=new Set(r.tokens)
      if (words.size!==r.tokens.length) throw new Error('Duplicate token ID')
      rows.push({index:i,words,weight:p.weights[i]!})
      const best=winner(rows)
      if (rows.length===5 || certified(rows,best,total,p.mode))
        return Object.freeze({request:null,selected:best.index,reads:rows.length})
    }
    closed=false
    const index=p.order[rows.length]!
    return Object.freeze({request:Object.freeze({scope:p.scope,task:p.task,index,origin:p.origins[index]!}),
      selected:null,reads:rows.length})
  }
  let started=false
  return Object.freeze({advance,retire(){closed=true}})
}
