import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prepareBatchSource,prepareBatchReview} from '../dist/client.js'

const key=n=>'sha256:'+String(n).padStart(64,'0')
const [receiver,...peers]=[0,1,2].map(method=>({origin:key(10+method),method}))
const plan=(mode,n=23,window=5)=>({mode,receiver,peers,window,size:3,scope:key(1),
  task:key(2),classes:key(3),revision:key(4),items:Array.from({length:n},(_,i)=>key(i+100))})
const yes=()=>true
function panel(p) {
  return p.items.map((_,i)=>i%2===0?
    [[2500,1000,596],[700,1749,1647],[0,2051,2045]]:
    [[1000,2096,1000],[4096,0,0],[4096,0,0]])
}
function play(p,data,wrap=(send=>send),active=yes) {
  const peers=p.peers.map((_,i)=>prepareBatchSource(p,i))
  const send=(peer,request)=>peers[peer].respond(request,yes,id=>data[p.items.indexOf(id)][peer+1])
  return prepareBatchReview(p).run(data.map(t=>t[0]),active,wrap(send))
}

test('pipelining combines ready masks without changing fragments, partial windows or decisions',()=>{
  for(const n of [1,7,8,9,39]) {
    const data=panel(plan('full',n,8))
    const [full,serial,separate,pipeline]=['full','serial','separate','pipeline'].map(mode=>{
      let requests=0,replies=0
      const p=plan(mode,n,8)
      const r=play(p,data,send=>(a,b)=>{
        requests+=b.length
        const out=send(a,b)
        replies+=out.length
        return out
      })
      assert.equal(r.requestBytes,requests)
      assert.equal(r.replyBytes,replies)
      assert.deepEqual(r.answers,Array(n).fill(0))
      return r
    })
    assert.equal(full.requests,2*Math.ceil(n/8))
    assert.equal(full.fragments,n*2)
    assert.ok(serial.requests<=full.requests)
    assert.equal(separate.fragments,pipeline.fragments)
    assert.equal(separate.requestBytes+separate.replyBytes-pipeline.requestBytes-pipeline.replyBytes,
      84*(separate.requests-pipeline.requests))
    if(n===39) assert.ok(pipeline.requests<separate.requests)
  }
})

test('source rejects stale scopes, duplicate positions, padding, refinement first and replay',()=>{
  const p=plan('pipeline',3)
  let req
  play(p,panel(p),send=>(peer,r)=>{req??=Buffer.from(r);return send(peer,r)})
  for(const change of [r=>r[5]^=1,r=>r[41]=1,r=>r[0]=1,r=>r[4]++,r=>r[45]|=128,
    r=>r[45]=0,r=>r[44]=0,r=>{r[40]=2;r[44]=2}]) {
    const sender=prepareBatchSource(p,0)
    const invalid=Buffer.from(req)
    change(invalid)
    let calls=0
    assert.throws(()=>sender.respond(invalid,yes,()=>{calls++;return [4096,0,0]}))
    assert.equal(calls,0)
    assert.throws(()=>sender.respond(req,yes,()=>[4096,0,0]))
  }
  const src=prepareBatchSource(p,0)
  const both=Buffer.concat([req,req.subarray(42)])
  both.writeUInt32BE(both.length-5,1)
  assert.throws(()=>src.respond(both,yes,()=>assert.fail()),/coordinate/)
  const same=prepareBatchSource(p,0)
  same.respond(req,yes,()=>[4096,0,0])
  assert.throws(()=>same.respond(req,yes,()=>[4096,0,0]),/Replayed/)
})

test('revocation and malformed replies release no partial result',()=>{
  const p=plan('pipeline',12)
  for(const index of [5,40,41]) assert.throws(()=>play(p,panel(p),send=>(a,r)=>{
    const b=send(a,r);b[index]^=1;return b
  }))
  let active=true
  assert.throws(()=>play(p,panel(p),send=>(a,r)=>{
    const out=send(a,r);active=false;return out
  },()=>active))
  const stopped=prepareBatchReview(p)
  stopped.retire()
  assert.throws(()=>stopped.run([],yes,()=>assert.fail()))
  const first=prepareBatchSource(p,0)
  let reads=0
  assert.throws(()=>play(p,panel(p),()=>((peer,req)=>first.respond(req,
    (_,item)=>item!==p.items[1],()=>{reads++;return [4096,0,0]}))))
  assert.equal(reads,0)
  assert.throws(()=>prepareBatchReview({...p,items:[key(1),key(1)]}))
})
