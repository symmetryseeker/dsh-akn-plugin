import {z} from 'zod'

const digest=z.string().regex(/^sha256:[0-9a-f]{64}$/)
const tag=z.strictObject({scope:digest,revision:digest,task:digest,classes:digest})
const request=tag.extend({item:digest})
const method=z.int().min(0).max(2)
const report=request.extend({origin:digest,method,units:z.array(z.int().min(0).max(4096)).min(2).max(256)})
const channel=z.strictObject({origin:digest,method,weight:z.int().min(1).max(6)})
const config=tag.extend({size:z.int().min(2).max(256),channels:z.tuple([channel,channel,channel])})
export type ViewReviewPlan=z.input<typeof config>
export type ViewReport=z.input<typeof report>
type State=z.input<typeof request>

/** Isolated three-view review. The host verifies sender identity, class
 * alignment, item matching and the historical plan, then checks each read.
 * A vote carries probability mass, never a veto or a replacement label. */
export function prepareViewReview(raw:ViewReviewPlan) {
  const p=config.parse(raw)
  if(new Set(p.channels.map(c=>c.origin)).size!==3||
     p.channels.reduce((s,c)=>s+c.weight,0)!==8) throw new Error('Invalid view allocation')
  const seen=new Set<string>()
  let busy=false,retired=false
  function decide(local:ViewReport,active:()=>State|null,read:(origin:string,method:number)=>ViewReport) {
    if(busy||retired) throw new Error('Closed view review')
    busy=true
    const first=report.parse(local)
    if(seen.has(first.item)) throw new Error('Repeated view item')
    seen.add(first.item)
    function verify(s:State|null) {
      if(retired||!s||s.scope!==p.scope||s.task!==p.task||s.classes!==p.classes||
         s.revision!==p.revision||s.item!==first.item) throw new Error('Stale view context')
    }
    verify(request.nullable().parse(active()))
    const total=Array<number>(p.size).fill(0)
    p.channels.forEach((c,i)=>{
      const r=i===0?first:report.parse(read(c.origin,c.method))
      verify(r)
      if(r.origin!==c.origin||r.method!==c.method||r.units.length!==p.size||
          r.units.reduce((a,b)=>a+b,0)!==4096) throw new Error('Invalid view report')
      r.units.forEach((v,j)=>{total[j]=total[j]!+c.weight*v})
      verify(request.nullable().parse(active()))
    })
    const original=first.units.indexOf(Math.max(...first.units))
    const top=total.indexOf(Math.max(...total))
    const change=2*total[top]!>3*total[original]!
    busy=false
    return Object.freeze({original,answer:change?top:original,reads:2,units:Object.freeze(total)})
  }
  return Object.freeze({decide,retire(){retired=true}})
}
