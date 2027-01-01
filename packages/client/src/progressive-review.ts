import {z} from 'zod'

const digest=z.string().regex(/^sha256:[0-9a-f]{64}$/)
const state=z.strictObject({scope:digest,revision:digest,task:digest,classes:digest,item:digest})
const source=z.strictObject({origin:digest,method:z.int().min(0).max(2)})
const size=z.int().min(2).max(256)
const vote=z.array(z.int().min(0).max(4096)).min(2).max(256)
  .refine(xs=>xs.reduce((s,v)=>s+v,0)===4096)
const plan=state.extend({size,receiver:source,peers:z.tuple([source,source]),
  mode:z.enum(['silent','full','serial','progressive'])})
const report=state.extend({...source.shape,units:vote})
const fragment=state.extend({...source.shape,op:z.int().min(0).max(2),payload:z.instanceof(Uint8Array)})
export type ProgressivePlan=z.input<typeof plan>
export type ProgressiveFragment=z.input<typeof fragment>
type State=z.input<typeof state>
type Source=z.input<typeof source>
type Interval={lo:number[],hi:number[]}
const full=0,coarse=1,refine=2
const total=(v:number[])=>v.reduce((a,b)=>a+b,0)

function choose(n:number,k:number) {
  if(n<k) return 0n
  let v=1n
  for(let i=1;i<=Math.min(k,n-k);i++) v=v*BigInt(n-i+1)/BigInt(i)
  return v
}

function width(mass:number,parts:number) {
  return Math.ceil((choose(mass+parts-1,parts-1)-1n).toString(2).length/8)
}

// Colexicographic rank of the separator positions for a fixed-sum vector.
function pack(v:number[]) {
  let rank=0n,pos=-1
  for(let i=0;i<v.length-1;i++) {
    pos+=1+v[i]!
    rank+=choose(pos,i+1)
  }
  const out=new Uint8Array(width(total(v),v.length))
  for(let i=out.length-1;i>=0;i--) {
    out[i]=Number(rank%256n)
    rank/=256n
  }
  return out
}

function unpack(bytes:Uint8Array,mass:number,parts:number) {
  if(bytes.length!==width(mass,parts)) throw new Error('Invalid review length')
  let rank=0n
  for(const b of bytes) rank=rank*256n+BigInt(b)
  if(rank>=choose(mass+parts-1,parts-1)) throw new Error('Invalid review rank')
  let end=mass+parts-1
  const v=Array<number>(parts)
  for(let k=parts-1;k>0;k--) {
    let lo=k-1,hi=end
    while(hi-lo>1) {
      const mid=(lo+hi)>>1
      if(choose(mid,k)<=rank) lo=mid
      else hi=mid
    }
    rank-=choose(lo,k)
    v[k]=end-lo-1
    end=lo
  }
  v[0]=end
  return v
}

/** One byte request op. The host authenticates the envelope and binds every
 * response from a source to the same immutable, authorized view report. */
export function encodeReviewFragment(raw:number[],op:number):Uint8Array {
  const units=vote.parse(raw)
  if(op===full) return pack(units)
  if(op===coarse) {
    const prefix=units.map(q=>Math.floor(q/256))
    return pack([...prefix,16-total(prefix)])
  }
  if(op===refine) return Uint8Array.from(units.slice(0,-1),q=>q%256)
  throw new Error('Unknown review operation')
}

// Intersect per-class bounds with the exact sum. For distinct i,j the
// largest i and smallest j are simultaneously attainable by transferring mass.
function tighten(lo:number[],hi:number[]):Interval {
  const left=4096-total(lo),right=total(hi)-4096
  if(left<0||right<0) throw new Error('Infeasible review prefix')
  return {lo:lo.map((x,j)=>Math.max(x,hi[j]!-right)),hi:hi.map((x,j)=>Math.min(x,lo[j]!+left))}
}

function receive(bytes:Uint8Array,n:number,op:number,prefix:number[]|undefined) {
  if(op===coarse) {
    const lo=unpack(bytes,16,n+1).slice(0,n).map(q=>256*q)
    return {box:tighten(lo,lo.map(x=>Math.min(x+255,4096))),prefix:lo}
  }
  let v:number[]
  if(op===full) v=unpack(bytes,4096,n)
  else {
    if(!prefix||bytes.length!==n-1) throw new Error('Invalid review refinement')
    v=Array.from(bytes,(b,i)=>b+prefix[i]!)
    const residual=4096-total(v)-prefix[n-1]!
    if(residual<0||residual>255) throw new Error('Inconsistent review refinement')
    v.push(prefix[n-1]!+residual)
  }
  return {box:{lo:v,hi:v},prefix:undefined}
}

function certify(local:number[],o:number,boxes:Interval[]) {
  const lo=local.map((v,j)=>v+boxes.reduce((s,b)=>s+b.lo[j]!,0))
  const hi=local.map((v,j)=>v+boxes.reduce((s,b)=>s+b.hi[j]!,0))
  if(hi.every((h,j)=>j===o||2*h<=3*lo[o]!)) return o
  const c=lo.indexOf(Math.max(...lo))
  if(2*lo[c]!>3*hi[o]!&&hi.every((h,j)=>j===c||lo[c]!>h||(lo[c]===h&&c<j))) return c
  return null
}

/** One isolated item. Consent must cover the entire pinned roster and
 * revision. The host prevents reuse across instances. No automatic I/O. */
export function prepareProgressiveReview(raw:ProgressivePlan) {
  const p=plan.parse(raw)
  if(new Set([p.receiver,...p.peers].map(v=>v.origin)).size!==3) throw new Error('Duplicate review source')
  let closed=false,retired=false
  function check(r:State|null) {
    if(retired||!r||r.item!==p.item||r.scope!==p.scope||r.task!==p.task||
       r.revision!==p.revision||r.classes!==p.classes) throw new Error('Stale progressive scope')
  }
  function decide(local:z.input<typeof report>,active:()=>State|null,
                  read:(peer:Readonly<Source>,op:number)=>ProgressiveFragment) {
    if(closed||retired) throw new Error('Closed progressive review')
    closed=true
    const first=report.parse(local)
    check(first)
    if(first.origin!==p.receiver.origin||first.method!==p.receiver.method||first.units.length!==p.size)
      throw new Error('Invalid local report')
    const original=first.units.indexOf(Math.max(...first.units))
    const boxes=p.peers.map(()=>({lo:Array<number>(p.size).fill(0),hi:Array<number>(p.size).fill(4096)}))
    const prefixes:(number[]|undefined)[]=[]
    const path:number[]=[]
    let bytes=0,contacts=0
    function verify() { check(state.nullable().parse(active())) }
    function finish(answer:number) {
      verify()
      return Object.freeze({original,answer,contacts,bytes,path:Object.freeze(path)})
    }
    function request(i:number,op:number) {
      const peer=p.peers[i]!
      verify()
      const r=fragment.parse(read(Object.freeze({...peer}),op))
      check(r)
      if(r.origin!==peer.origin||r.method!==peer.method||r.op!==op) throw new Error('Wrong progressive reply')
      const packet=receive(Uint8Array.from(r.payload),p.size,op,prefixes[i])
      boxes[i]=packet.box
      prefixes[i]=packet.prefix
      bytes+=1+r.payload.length
      contacts+=Number(op!==refine)
      path.push(3*i+op)
      verify()
      return certify(first.units,original,boxes)
    }
    verify()
    if(p.mode==='silent') return finish(original)
    const ops=p.mode==='progressive'?[coarse,refine]:[full]
    for(const op of ops) for(let i=0;i<2;i++) {
      if(op===refine&&boxes[i]!.lo.every((x,j)=>x===boxes[i]!.hi[j])) continue
      const answer=request(i,op)
      if(answer!==null&&(p.mode!=='full'||i===1)) return finish(answer)
    }
    throw new Error('Unresolved review')
  }
  return Object.freeze({decide,retire(){retired=true}})
}

// History is an authorized, complete counterfactual panel. Selectively logged
// observations do not identify outcomes under the unobserved pairs.
const history=state.omit({item:true}).extend({
  size,receiver:source,peers:z.array(source).min(2).max(12),
  cases:z.array(z.strictObject({item:digest,truth:z.int().min(0).max(255),
    local:vote,others:z.array(vote).min(2).max(12)})).min(1).max(2048)
})
export type LocalViewHistory=z.input<typeof history>
const top=(v:number[])=>v.indexOf(Math.max(...v))

/** Fit on older complete examples within one authorized receiver and revision.
 * Neither the current peer reports nor the current outcome enter selection. */
export function prepareLocalViewRouting(raw:LocalViewHistory) {
  const p=history.parse(raw)
  const n=p.cases.length
  const prior=new Set(p.cases.map(c=>c.item))
  if(new Set([p.receiver,...p.peers].map(t=>t.origin)).size!==p.peers.length+1||prior.size!==n||
     p.cases.some(c=>c.truth>=p.size||c.local.length!==p.size||c.others.length!==p.peers.length||
       c.others.some(v=>v.length!==p.size))) throw new Error('Invalid route history')
  const risk=p.peers.map((_,i)=>p.cases.reduce((s,c)=>
    s+c.others[i]!.reduce((r,x,k)=>r+(x-(k===c.truth?4096:0))**2,0),0))
  const pairs=[]
  for(let a=0;a<p.peers.length;a++) for(let b=a+1;b<p.peers.length;b++) {
    let brier=0
    const effects=p.cases.map(c=>{
      const v=c.local.map((x,j)=>x+c.others[a]![j]!+c.others[b]![j]!)
      brier+=v.reduce((s,x,j)=>s+(x-(j===c.truth?12288:0))**2,0)
      const o=top(c.local),w=top(v)
      if(2*v[w]!<=3*v[o]!) return 0
      return w===c.truth?1000:o===c.truth?-1500:0
    })
    const order=risk[a]!<=risk[b]!?[a,b]:[b,a]
    pairs.push({order,effects,brier,overall:total(effects)})
  }
  const ranked=pairs.sort((a,b)=>a.brier-b.brier)
  let retired=false
  function route(input:z.input<typeof report>) {
    const r=report.parse(input)
    if(retired||r.scope!==p.scope||r.task!==p.task||r.revision!==p.revision||r.classes!==p.classes||
       prior.has(r.item)||r.units.length!==p.size||r.origin!==p.receiver.origin||r.method!==p.receiver.method)
      throw new Error('Invalid routing context')
    const nearest=p.cases.map((c,i)=>({i,d:c.local.reduce((s,x,j)=>s+(x-r.units[j]!)**2,0)}))
      .sort((a,b)=>a.d-b.d).slice(0,11)
    let chosen=ranked[0]!,value=-Infinity
    for(const pair of ranked) {
      const score=n*nearest.reduce((s,t)=>s+pair.effects[t.i]!,0)+8*pair.overall
      if(score>value) { value=score;chosen=pair }
    }
    const denominator=n*(nearest.length+8)
    const peers=chosen.order.map(j=>Object.freeze({...p.peers[j]!})) as [Source,Source]
    return Object.freeze({peers:Object.freeze(peers),value,denominator,
      reason:value*4>9*denominator?'expected_gain' as const:'below_cost' as const})
  }
  return Object.freeze({route,retire(){retired=true}})
}
