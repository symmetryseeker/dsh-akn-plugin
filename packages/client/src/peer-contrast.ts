import { z } from 'zod'

const digest = z.string().regex(/^sha256:[0-9a-f]{64}$/)
const option = z.int().min(0).max(3)
const gap = z.int().min(-1000).max(1000)
const peer = z.strictObject({
  origin:digest, choice:option, strong:z.boolean(),
  // One [raw, length-adjusted] lead over the best alternative per
  // proposed answer. Multiple observers need not have the same tokenizer.
  margins:z.array(z.tuple([gap,gap])).min(1).max(4),
})
const panel = z.array(peer).length(5).refine(rows=>{
  let n = 0
  for (const p of rows) {
    if (p.choice > n) return false
    if (p.choice === n) n++
  }
  return new Set(rows.map(p=>p.origin)).size===5 && rows.every(p=>
    p.margins.length===n && p.margins.every(([raw],i)=>i===p.choice ? raw>=0 : raw<=0) &&
    p.margins.filter(([,norm])=>norm>0).length<=1)
})
const history = z.array(z.strictObject({peers:panel, outcome:z.int().min(-1).max(3)})).min(1)
const stamp = z.strictObject({scope:digest, index:z.int().nonnegative(), peers:panel})
type Peers = z.infer<typeof panel>
type Method = 'pooled' | 'raw' | 'specific'
type Example = {x:number[], y:number}

// The same scale and regularization apply to the tied-coefficient control.
// A sum divided by sqrt(5) is the projection onto the unit all-ones vector.
function features(peers: Peers, candidate: number, method: Method) {
  const rows = peers.map(p=>{
    const own = Number(p.choice===candidate)
    const [raw,norm] = p.margins[candidate]!
    const first = [own,own*Number(p.strong),raw/1000]
    return method==='raw' ? first : [...first,norm/1000,Number(norm>0)]
  })
  if (method==='pooled') return [1,...rows[0]!.map((_,i)=>
    rows.reduce((s,r)=>s+r[i]!,0)/Math.sqrt(5))]
  return [1,...rows.flat()]
}

function probability(beta:number[], x:number[]) {
  let score = 0
  for (let j=0;j<x.length;j++) score += beta[j]!*x[j]!
  return 1/(1+Math.exp(-score))
}

function fit(data: Example[]) {
  const beta = data[0]!.x.map(()=>0)
  for (let step=0;step<240;step++) {
    const grad = beta.map(()=>0)
    for (const {x,y} of data) {
      const err = probability(beta,x)-y
      for (let j=0;j<x.length;j++) grad[j] = grad[j]!+err*x[j]!
    }
    for (let j=0;j<beta.length;j++) {
      const penalty = j===0 ? 0 : 0.005*beta[j]!
      beta[j] = beta[j]!-0.2*(grad[j]!/data.length+penalty)
    }
  }
  return beta
}

/** Isolated replay over an already authorized revision. Host must bind the
 * scope to the calibration snapshot, receiver cohort, source revisions and
 * policy. No I/O, implicit grants, current outcomes or online updates. */
export function preparePeerContrast(scope: string, calibration:z.input<typeof history>) {
  digest.parse(scope)
  const records = history.parse(calibration)
  const origins = records[0]!.peers.map(p=>p.origin)
  function aligned(peers: Peers) { return peers.every((p,i)=>p.origin===origins[i]) }
  for (const {peers,outcome} of records)
    if (!aligned(peers) || outcome>=peers[0]!.margins.length) throw new Error('Unaligned calibration')
  function train(method: Method) {
    const beta = fit(records.flatMap(({peers,outcome})=>peers[0]!.margins.map((_,i)=>
      ({x:features(peers,i,method),y:Number(outcome===i)}))))
    return (peers: Peers) => peers[0]!.margins.map((_,i)=>
      Math.round(1e6*probability(beta,features(peers,i,method))))
  }
  const specific = train('specific'), pooled = train('pooled'), raw = train('raw')
  let next = 0, active = true
  function review(activeScope:string|null, input:z.input<typeof stamp>) {
    if (!active || activeScope!==scope) {
      active = false
      throw new Error('Inactive peer review')
    }
    active = false
    const packet = stamp.parse(input)
    const {peers} = packet
    if (packet.scope!==scope || packet.index!==next || !aligned(peers))
      throw new Error('Misbound peer review')
    const choose = (scores:number[], guard=true) => {
      const best = Math.max(...scores)
      return peers.map(({choice})=> {
        const local = scores[choice]!
        if (local===best || (guard && 2*best<=3*local+2000)) return choice
        return scores.indexOf(best)
      })
    }
    const estimates = specific(peers)
    const result = {specific:choose(estimates), pooled:choose(pooled(peers)),
      raw:choose(raw(peers)), unguarded:choose(estimates,false)}
    next++
    active = true
    return result
  }
  return Object.freeze({review,retire(){active=false}})
}
