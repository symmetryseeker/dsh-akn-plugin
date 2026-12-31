import {z} from 'zod'

const slot = z.int().min(0).max(4)
const digest = z.string().regex(/^sha256:[0-9a-f]{64}$/)
const spec = z.strictObject({
  scope:digest, receiver:slot, options:z.int().min(2).max(13), local:z.int().min(0).max(63),
  mode:z.enum(['tags','full','nominated','dispute','quorum']),
  limit:z.int().nonnegative(),
})
const reply = z.strictObject({scope:digest, slot, body:z.instanceof(Uint8Array)})
type Pair = [number, number]
export type DisclosurePlan = z.input<typeof spec>
export type DisclosureStep =
  | {kind:'read', slots:number[], request:Uint8Array, expectedBytes:number}
  | {kind:'done', tags:number[], nominees:number[], margins:(Pair[]|null)[], bytes:number, rounds:number}
  | {kind:'defer', reason:'scope'|'budget', bytes:number}

function validateTag(tag:number, options:number) {
  if (tag>=64 || (tag & 15)>=options) throw new Error('Invalid peer tag')
}

function unpack(body:Uint8Array, tag:number, ids:number[]): Pair[] {
  let adjusted = false
  const data = new DataView(body.buffer,body.byteOffset,body.byteLength)
  return ids.map((id,i)=>{
    const raw = data.getInt16(4*i)
    const norm = data.getInt16(4*i+2)
    const own = (tag & 15)===id
    if (Math.abs(raw)>1000 || Math.abs(norm)>1000 || (own?raw<0:raw>0) ||
        (own && ((norm>0)!==!!(tag&32))) || (adjusted && norm>0))
      throw new Error('Inconsistent peer evidence')
    if (norm>0) adjusted = true
    return [raw,norm]
  })
}

/** Ordered local transport on four already authorized, single-use channels.
 * The host pins the question, pseudonyms, roster, receiver and revisions to
 * scope, and rechecks each send. Envelope metadata is outside the byte budget.
 * The budget reserves requests AND replies. A deferral never releases a partial panel. */
export function openPeerDisclosure(input:DisclosurePlan) {
  const {scope,receiver,options,local,mode,limit} = spec.parse(input)
  validateTag(local,options)
  const slots = [0,1,2,3,4].filter(i=>i!==receiver)
  const tags = Array<number>(5).fill(-1)
  tags[receiver] = local
  const margins: (Pair[]|null)[] = [null,null,null,null,null]
  let ids:number[] = []
  let started = false, closed = false, detail = false
  let bytes = 0, rounds = 0, width = 0

  function issue(request:Uint8Array, expectedBytes:number): DisclosureStep {
    const reserve = slots.length*(request.byteLength+expectedBytes)
    if (bytes+reserve>limit) return {kind:'defer',reason:'budget',bytes}
    width = expectedBytes
    started = true
    closed = false
    return {kind:'read',slots:slots.slice(),request,expectedBytes}
  }

  function step(activeScope:string|null, replies:readonly z.input<typeof reply>[]=[]):DisclosureStep {
    if (closed) throw new Error('Disclosure closed')
    closed = true
    if (activeScope!==scope) return {kind:'defer',reason:'scope',bytes}
    if (!Array.isArray(replies) || replies.length!==(started?4:0))
      throw new Error('Incomplete or unsolicited peer batch')
    if (!started) {
      if (mode==='full') ids = Array.from({length:options},(_,i)=>i)
      return issue(Uint8Array.of(Number(mode==='full')),1+4*ids.length)
    }
    for (const [i,expected] of slots.entries()) {
      const r = reply.parse(replies[i])
      if (r.scope!==scope || r.slot!==expected || r.body.length!==width)
        throw new Error('Invalid peer envelope')
      if (!detail) {
        validateTag(r.body[0]!,options)
        tags[expected] = r.body[0]!
      }
      if (ids.length) margins[expected] = unpack(r.body.subarray(detail?0:1),tags[expected]!,ids)
      bytes += (detail?2:1)+r.body.byteLength
    }
    rounds++
    const votes = tags.map(v=>v&15)
    const nominees = [...new Set(votes)]
    const n = nominees.length
    const large = nominees.some(v=>votes.filter(x=>x===v).length>=4)
    const contested = n>=2 && n<=4
    if (!detail && (mode==='nominated' || (mode==='dispute' && contested) ||
        (mode==='quorum' && contested && !large))) {
      detail = true
      ids = nominees.slice().sort((a,b)=>a-b)
      const mask = ids.reduce((m,i)=>m | (1<<i),0x8000)
      return issue(Uint8Array.of(mask>>8,mask&255),4*ids.length)
    }
    // Return evidence only for proposed choices, in first-nomination order.
    for (const i of slots) {
      const row = margins[i]
      if (row) margins[i] = nominees.map(x=>row[ids.indexOf(x)]!)
    }
    return {kind:'done',tags,nominees,margins,bytes,rounds}
  }
  return Object.freeze({step, retire(){closed=true}})
}
