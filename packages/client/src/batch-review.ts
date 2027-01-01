import {z} from 'zod'
import {encodeReviewFragment,prepareProgressiveReview,type ProgressiveFragment} from './progressive-review.js'

const digest=z.string().regex(/^sha256:[0-9a-f]{64}$/)
const source=z.strictObject({origin:digest,method:z.int().min(0).max(2)})
const plan=z.strictObject({
  scope:digest,revision:digest,task:digest,classes:digest,receiver:source,
  peers:z.tuple([source,source]),size:z.int().min(2).max(256),
  items:z.array(digest).min(1).max(8192),window:z.int().min(1).max(128),
  mode:z.enum(['full','serial','separate','pipeline'])
})
export type BatchReviewPlan=z.input<typeof plan>
type Session=z.output<typeof plan>
type Packet={block:number,op:number,positions:number[]}
type Allowed=(peer:number,item:string)=>boolean
const header=42

function init(raw:BatchReviewPlan) {
  const p=plan.parse(raw)
  if(new Set(p.items).size!==p.items.length||new Set([p.receiver,...p.peers].map(s=>s.origin)).size!==3)
    throw new Error('Duplicate batch identity')
  return p
}

function schedule(p:Session) {
  return p.mode==='full'||p.mode==='serial'?[0,3]:[1,4,2,5]
}

function coordinates(p:Session,block:number,stage:number) {
  return (p.mode==='separate'?block*4:block)+stage
}

function count(p:Session,block:number) {
  return Math.min(p.window,p.items.length-p.window*block)
}

function bytesPerItem(p:Session) {
  const v=Array<number>(p.size).fill(0)
  v[0]=4096
  return [0,1,2].map(op=>encodeReviewFragment(v,op).length)
}

// The host installs one immutable ordered item table per scope, binds both
// endpoints to that scope and authorizes every row. This identifier is not a
// credential. One uncompressed length prefix and context header per direction.
function envelope(p:Session,peer:number,wave:number,reply:boolean,body:Uint8Array) {
  const frame=Buffer.alloc(header+body.length)
  frame.writeUInt32BE(frame.length-5,1)
  frame.write(p.scope.slice(7),5,32,'hex')
  frame.writeUInt32BE(wave,37)
  frame[41]=peer+(reply?128:0)
  frame.set(body,header)
  return frame
}

function parse(p:Session,peer:number,reply:boolean,packet:Uint8Array) {
  if(!(packet instanceof Uint8Array)||packet.length<header||packet.length>150000)
    throw new Error('Invalid batch length')
  const frame=Buffer.from(packet)
  if(frame[0]!==0||frame.readUInt32BE(1)!==frame.length-5||frame.toString('hex',5,37)!==p.scope.slice(7)
      ||frame[41]!==peer+(reply?128:0)) throw new Error('Wrong batch envelope')
  return {wave:frame.readUInt32BE(37),body:frame.subarray(header)}
}

function masks(p:Session,packets:Packet[]) {
  return Buffer.concat(packets.map(({block,op,positions})=>{
    const b=Buffer.alloc(3+Math.ceil(count(p,block)/8))
    b.writeUInt16BE(block)
    b[2]=op
    for(const pos of positions) {
      const j=3+Math.floor(pos/8)
      b[j]=b[j]!|(1<<(pos%8))
    }
    return b
  }))
}

function decode(p:Session,peer:number,wave:number,body:Buffer) {
  const requests:{i:number,op:number}[]=[]
  const used=new Set<number>()
  for(let offset=0;offset<body.length;) {
    if(offset+3>body.length) throw new Error('Truncated batch mask')
    const block=body.readUInt16BE(offset),op=body[offset+2]!
    const stage=op<=2?schedule(p).indexOf(3*peer+op):-1
    const n=count(p,block),length=Math.ceil(n/8)
    if(used.has(block)||n<1||stage<0||coordinates(p,block,stage)!==wave||offset+3+length>body.length)
      throw new Error('Invalid batch coordinate')
    used.add(block)
    let selected=0
    for(let pos=0;pos<length*8;pos++) {
      if((body[offset+3+Math.floor(pos/8)]!&(1<<(pos%8)))===0) continue
      if(pos>=n) throw new Error('Invalid batch padding')
      requests.push({i:block*p.window+pos,op})
      selected++
    }
    if(selected===0) throw new Error('Empty batch mask')
    offset+=3+length
  }
  if(!requests.length) throw new Error('Empty batch')
  return requests
}

/** Offline peer stub. A revoked, malformed or replayed request closes the
 * session. No item may be fetched twice or refined before its prefix. */
export function prepareBatchSource(raw:BatchReviewPlan,slot:number) {
  const p=init(raw)
  const peer=z.int().min(0).max(1).parse(slot)
  const previous=Array<number>(p.items.length).fill(-1)
  let last=-1,closed=false,busy=false
  function respond(request:Uint8Array,active:Allowed,fetch:(item:string)=>number[]) {
    if(closed||busy) throw new Error('Closed batch source')
    busy=true
    const {wave,body}=parse(p,peer,false,request)
    if(wave<=last) throw new Error('Replayed batch')
    const rows=decode(p,peer,wave,body)
    function verify(i:number) {
      if(!active(peer,p.items[i]!)||closed) throw new Error('Batch read denied')
    }
    for(const {i,op} of rows) {
      if(previous[i]!== (op===2?1:-1)) throw new Error('Invalid batch history')
      verify(i)
    }
    const chunks=rows.map(({i,op})=>{
      verify(i)
      const units=fetch(p.items[i]!)
      if(units.length!==p.size) throw new Error('Wrong batch alphabet')
      const fragment=encodeReviewFragment(units,op)
      previous[i]=op
      verify(i)
      return fragment
    })
    rows.forEach(({i})=>verify(i))
    last=wave
    const packet=envelope(p,peer,wave,true,Buffer.concat(chunks))
    busy=false
    return packet
  }
  return Object.freeze({respond,retire(){closed=true}})
}

/** Advance the frozen single-item reviewer only as far as the next missing
 * fragment. Coalesce ready masks per authorized peer, never across sessions. */
export function prepareBatchReview(raw:BatchReviewPlan) {
  const p=init(raw)
  const ops=schedule(p),lengths=bytesPerItem(p)
  let started=false,closed=false
  function run(input:number[][],active:Allowed,exchange:(peer:number,data:Uint8Array)=>Uint8Array) {
    if(started||closed) throw new Error('Closed batch review')
    started=true
    const local=structuredClone(input)
    if(local.length!==p.items.length) throw new Error('Misaligned batch')
    const cache=p.items.map(()=>new Map<number,ProgressiveFragment>())
    const answers=Array<number>(local.length).fill(-1)
    const pending=new Map<number,Map<number,Packet>>()
    const mode=p.mode==='separate'||p.mode==='pipeline'?'progressive':p.mode
    const tag={scope:p.scope,revision:p.revision,task:p.task,classes:p.classes}
    function verify(peer:number,i:number) {
      if(!active(peer,p.items[i]!)||closed) throw new Error('Stale batch context')
    }
    const missing=Symbol('pending fragment')
    function advance(i:number,after:number) {
      const state={...tag,item:p.items[i]!}
      const review=prepareProgressiveReview({...state,receiver:p.receiver,peers:p.peers,size:p.size,mode})
      try {
        const r=review.decide({...state,...p.receiver,units:local[i]!},()=>{
          verify(0,i)
          verify(1,i)
          return state
        },(src,op)=>{
          const peer=p.peers[0].origin===src.origin?0:1
          const action=3*peer+op
          const hit=cache[i]!.get(action)
          if(hit) return hit
          const block=Math.floor(i/p.window)
          const wave=coordinates(p,block,ops.indexOf(action))
          if(wave<=after) throw new Error('Out-of-order batch read')
          const key=2*wave+peer
          let queue=pending.get(key)
          if(!queue) {queue=new Map();pending.set(key,queue)}
          let mask=queue.get(block)
          if(!mask) {mask={block,op,positions:[]};queue.set(block,mask)}
          mask.positions.push(i%p.window)
          throw missing
        })
        answers[i]=r.answer
      } catch(e) {
        if(e!==missing) throw e
      } finally {review.retire()}
    }
    const blocks=Math.ceil(local.length/p.window)
    let requests=0,requestBytes=0,replyBytes=0,fragments=0,waves=0
    const last=coordinates(p,blocks-1,ops.length-1)
    for(let wave=0;wave<=last;wave++) {
      const start=p.mode==='separate'?wave/4:wave
      if(Number.isInteger(start)&&start<blocks) {
        for(let j=0;j<count(p,start);j++) advance(start*p.window+j,wave-1)
      }
      let issued=false
      for(const peer of [0,1]) {
        const key=2*wave+peer
        const jobs=pending.get(key)
        if(!jobs) continue
        pending.delete(key)
        const packets=[...jobs.values()].sort((a,b)=>a.block-b.block)
        const body=masks(p,packets)
        const rows=decode(p,peer,wave,body)
        rows.forEach(({i})=>verify(peer,i))
        const req=envelope(p,peer,wave,false,body)
        const reply=exchange(peer,req)
        const response=parse(p,peer,true,reply)
        if(response.wave!==wave) throw new Error('Stale batch reply')
        let cursor=0
        for(const {i,op} of rows) {
          verify(peer,i)
          const next=cursor+lengths[op]!
          if(next>response.body.length) throw new Error('Truncated batch response')
          cache[i]!.set(peer*3+op,{...tag,item:p.items[i]!,...p.peers[peer]!,op,
            payload:response.body.subarray(cursor,next)})
          cursor=next
        }
        if(cursor!==response.body.length) throw new Error('Extra batch bytes')
        rows.forEach(({i})=>advance(i,wave))
        requests++
        issued=true
        requestBytes+=req.length
        replyBytes+=reply.length
        fragments+=rows.length
      }
      waves+=Number(issued)
    }
    if(pending.size||answers.includes(-1)) throw new Error('Unresolved batch')
    for(let i=0;i<answers.length;i++) {verify(0,i);verify(1,i)}
    return Object.freeze({answers:Object.freeze(answers),requests,requestBytes,replyBytes,fragments,waves})
  }
  return Object.freeze({run,retire(){closed=true}})
}
