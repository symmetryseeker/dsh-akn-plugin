import {z} from 'zod'
import {chooseCorroboratedValue} from './consensus.js'

const id=z.string().regex(/^sha256:[0-9a-f]{64}$/)
const tag=z.strictObject({scope:id,subject:id,revision:id})
const note=tag.extend({evidence:id,origin:id,parents:z.array(id).max(16),
  stance:z.enum(['support','challenge','uncertain']),verified:z.boolean(),withdrawn:z.boolean()})
const snapshot=tag.extend({records:z.array(note).max(1024)})
export type ClaimBoundary=z.input<typeof snapshot>

/** For one exact proposition and revision. The host supplies the complete
 * authorized snapshot and attests origins and independent root identities.
 * A review recommendation neither promotes evidence nor authorizes reads. */
export function assessClaimBoundary(raw:ClaimBoundary,active:()=>string|null) {
  const p=snapshot.parse(raw)
  function verify() {
    if(active()!==p.scope) throw new Error('Inactive claim snapshot')
  }
  verify()
  const seen=new Map<string,z.output<typeof note>>()
  for(const r of p.records) {
    if(r.scope!==p.scope||r.subject!==p.subject||r.revision!==p.revision)
      throw new Error('Mixed claim context')
    if(new Set(r.parents).size!==r.parents.length) throw new Error('Duplicate parent')
    r.parents.sort()
    const old=seen.get(r.evidence)
    if(old&&JSON.stringify(old)!==JSON.stringify(r)) throw new Error('Conflicting evidence identity')
    seen.set(r.evidence,r)
  }
  const blocked=new Map<string,boolean>()
  const stack=new Set<string>()
  function withdrawn(key:string):boolean {
    const prior=blocked.get(key)
    if(prior!==undefined) return prior
    const r=seen.get(key)
    if(!r||stack.has(key)) throw new Error('Incomplete or cyclic provenance')
    stack.add(key)
    const inherited=r.parents.map(withdrawn).some(Boolean)
    stack.delete(key)
    blocked.set(key,r.withdrawn||inherited)
    return r.withdrawn||inherited
  }
  const live=[...seen.values()].filter(r=>!withdrawn(r.evidence))
  const warnings=live.filter(r=>r.stance!=='support').map(r=>r.evidence).sort()
  const roots=live.filter(r=>r.parents.length===0&&r.verified&&r.stance==='support')
  const vote=chooseCorroboratedValue(p.scope,p.subject,roots.map(r=>({...r,value:p.subject})))
  const sources=new Set(roots.map(r=>r.origin)).size
  const decision=warnings.length?'verify':vote.decision==='use'?'eligible':'insufficient'
  verify()
  return Object.freeze({decision,sources,warnings:Object.freeze(warnings),excluded:seen.size-live.length,
    relays:live.filter(r=>r.parents.length>0).length})
}
