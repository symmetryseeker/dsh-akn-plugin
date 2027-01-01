import {z} from 'zod'
import {encodeReviewFragment} from './progressive-review.js'

const digest=z.string().regex(/^sha256:[0-9a-f]{64}$/)
const exits=z.strictObject({
  n:z.int().min(1).max(1000000),serialSecond:z.int().nonnegative(),
  prefixSecond:z.int().nonnegative(),firstDetail:z.int().nonnegative(),secondDetail:z.int().nonnegative()
}).refine(r=>r.serialSecond<=r.prefixSecond&&r.prefixSecond<=r.n&&
    r.firstDetail<=r.prefixSecond&&r.secondDetail<=r.prefixSecond)
const request=z.strictObject({
  scope:digest,profile:digest,calibration:z.strictObject({profile:digest,exits}),
  size:z.int().min(2).max(256),rows:z.int().min(1).max(8192),window:z.int().min(1).max(128),
  extraBytes:z.int().min(0).max(1000000),budget:z.int().nonnegative()
})
export type TransportRequest=z.input<typeof request>

/** The host binds a calibration profile to task, receiver, peer order, model,
 * host, class dictionary and revision. counts are from complete historical
 * panels only. A reservation covers the entire session, including its tail.
 * Estimated costs use iid historical path rates. Bounds do not assume iid. */
export function selectReviewTransport(input:TransportRequest,active:()=>string|null) {
  const p=request.parse(input)
  if(active()!==p.scope||p.profile!==p.calibration.profile) throw new Error('Stale transport context')
  const r=p.calibration.exits
  const vector=Array<number>(p.size).fill(0)
  vector[0]=4096
  const width=[0,1,2].map(op=>encodeReviewFragment(vector,op).length)
  const envelope=84+p.extraBytes
  function cost(pipeline:boolean,extreme:'low'|'high'|'estimate') {
    // A frame is absent only when every scheduled group in it is empty.
    const empty=new Map<number,number>()
    let bytes=0
    for(let pos=0,b=0;pos<p.rows;pos+=p.window,b++) {
      const count=Math.min(p.window,p.rows-pos)
      function group(stage:number,op:number,hits:number) {
        const rate=stage===0||extreme==='high'?1:extreme==='low'?0:hits/r.n
        const none=(1-rate)**count
        const index=2*(b+stage)+(stage%2)
        bytes+=count*rate*width[op]!+(1-none)*(3+Math.ceil(count/8))
        empty.set(index,(empty.get(index)??1)*none)
      }
      if(pipeline) {
        group(0,1,r.n)
        group(1,1,r.prefixSecond)
        group(2,2,r.firstDetail)
        group(3,2,r.secondDetail)
      } else {
        group(0,0,r.n)
        group(1,0,r.serialSecond)
      }
    }
    for(const none of empty.values()) bytes+=envelope*(1-none)
    return bytes
  }
  function forecast(pipeline:boolean) {
    return Object.freeze({minimum:cost(pipeline,'low'),maximum:cost(pipeline,'high'),
      milliBytes:Math.round(1000*cost(pipeline,'estimate'))})
  }
  const serial=forecast(false),pipeline=forecast(true)
  const s=serial.maximum<=p.budget,b=pipeline.maximum<=p.budget
  const mode=!s&&!b?'defer':b&&(!s||pipeline.milliBytes<serial.milliBytes)?'pipeline':'serial'
  const reserved=mode==='defer'?0:mode==='pipeline'?pipeline.maximum:serial.maximum
  const reason=mode==='defer'?'over_budget':s!==b?'only_feasible':
    serial.milliBytes===pipeline.milliBytes?'serial_tie':'lower_estimate'
  if(active()!==p.scope) throw new Error('Retired transport context')
  return Object.freeze({scope:p.scope,profile:p.profile,serial,pipeline,mode,reason,reserved})
}
