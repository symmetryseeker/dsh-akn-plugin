import {test} from 'node:test'
import assert from 'node:assert/strict'
import {openPeerDisclosure} from '../dist/client.js'

const scope='sha256:'+'8'.repeat(64)
const plan = {scope,receiver:2,local:0,options:13,mode:'dispute',limit:1000}
const replies = tags=>tags.map((v,i)=>({scope,slot:[0,1,3,4][i],body:Uint8Array.of(v)}))
const pair = a=>[a>>8 & 255,a&255,0,0]

test('selective disclosure requests only nominated margins and restores nomination order',()=>{
  const run=openPeerDisclosure(plan)
  const first=run.step(scope)
  assert.deepEqual(first.request,Uint8Array.of(0))
  assert.deepEqual(first.slots,[0,1,3,4])
  const tags=replies([12,1,0,12])
  const next=run.step(scope,tags)
  assert.deepEqual(next.request,Uint8Array.of(0x90,3))
  assert.equal(next.expectedBytes,12)
  const done=run.step(scope,tags.map(r=>({...r,body:Uint8Array.from([0,1,12].flatMap(i=>
    pair(i===r.body[0]?50:-10-i)))})))
  assert.deepEqual(done.nominees,[12,1,0])
  assert.deepEqual(done.margins[1],[[-22,0],[50,0],[-10,0]])
  assert.equal(done.margins[2],null)
  assert.equal(done.bytes,64)
  assert.equal(done.rounds,2)
  assert.throws(()=>run.step(scope))
})

test('budget is reserved in both directions before reading and cancellation closes the exchange',()=>{
  for (const [limit,mode] of [[7,'tags'],[215,'full']]) {
    assert.deepEqual(openPeerDisclosure({...plan,limit,mode}).step(scope),{kind:'defer',reason:'budget',bytes:0})
  }
  const run=openPeerDisclosure({...plan,limit:47})
  run.step(scope)
  assert.deepEqual(run.step(scope,replies([1,0,0,0])),{kind:'defer',reason:'budget',bytes:8})
  assert.throws(()=>run.step(scope))
  const cancel=openPeerDisclosure(plan)
  cancel.step(scope)
  assert.deepEqual(cancel.step(null),{kind:'defer',reason:'scope',bytes:0})
  assert.throws(()=>cancel.step(scope))
})

test('unanimity, unsupported five-way splits and a four-vote quorum release tags only',()=>{
  for (const [mode,tags] of [['dispute',[0,0,0,0]],['dispute',[1,2,3,4]],['quorum',[1,0,0,0]]]) {
    const run=openPeerDisclosure({...plan,mode})
    run.step(scope)
    const result=run.step(scope,replies(tags))
    assert.equal(result.bytes,8)
    assert.equal(result.rounds,1)
    assert.ok(result.margins.every(x=>x===null))
  }
})

test('reject leaking, cross-scope, missing, malformed and inconsistent evidence',()=>{
  assert.throws(()=>openPeerDisclosure({...plan,gold:0}))
  for (const patch of [{slot:1},{scope:'sha256:'+'a'.repeat(64)},{gold:1},
    {body:Uint8Array.of(64)},{body:Uint8Array.of(13)},{body:Uint8Array.of(1,0)}]) {
    const run=openPeerDisclosure(plan)
    run.step(scope)
    const rs=replies([1,0,0,0])
    Object.assign(rs[0],patch)
    assert.throws(()=>run.step(scope,rs))
    assert.throws(()=>run.step(scope,rs))
  }
  for (const content of [[...pair(0),...pair(1001)],[...pair(0),...pair(-3)],
    [...pair(0),0,0,0,1],[...pair(0)]]) {
    const run=openPeerDisclosure(plan)
    run.step(scope)
    const rs=replies([1,0,0,0])
    run.step(scope,rs)
    assert.throws(()=>run.step(scope,rs.map(r=>({...r,body:Uint8Array.from(content)}))))
  }
  const run=openPeerDisclosure(plan)
  run.step(scope)
  assert.throws(()=>run.step(scope,[]))
  const revoked=openPeerDisclosure(plan)
  revoked.retire()
  assert.throws(()=>revoked.step(scope))
})
