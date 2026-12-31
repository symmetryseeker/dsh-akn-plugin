import {test} from 'node:test'
import assert from 'node:assert/strict'
import {CertifiedReviewWaves,prepareBinaryReviews} from '../dist/client.js'

const id = i => 'sha256:'+String(i).padStart(64,'0')
const generation = id(6), scope = id(7)
const panel = (pairs,order='roster',margin=0) => ({generation,options:2,order,margin,
  roster:pairs.map((weights,i)=>({weights,origin:id(i)}))})
const uniform = () => panel(Array.from({length:5},()=>[2,2]))
const request = {generation,scope,receiver:0,localTier:1,limit:4,fullAudit:true}
const reply = (slot,sameAs=0) => ({slot,sameAs,scope,tier:0})

test('binary bounds reproduce the general planner for every peer assignment in two panels',()=>{
  for (const spec of [uniform(),panel([[0,1],[0,0],[5,0],[3,5],[1,3]],'max_weight',1)]) {
    const prepared = prepareBinaryReviews(spec)
    for (let receiver=0;receiver<5;receiver++) for (const localTier of [0,1]) {
      for (let bits=0;bits<256;bits++) {
        const row = {...request,receiver,localTier,fullAudit:false}
        const {generation:_,...plan} = {...spec,...row}
        const general = new CertifiedReviewWaves(plan)
        const fast = prepared.start(row)
        let rest = bits, same = receiver, different = null, replies = []
        for (;;) {
          const next = general.step(scope,replies)
          assert.deepEqual(fast.step(scope,replies),next)
          if (next.kind !== 'read') break
          replies = next.slots.map(slot=>{
            const other = rest & 1
            const r = {scope,slot,tier:(rest>>1)&1,sameAs:other?different:same}
            if (other) different = slot
            else same = slot
            rest >>= 2
            return r
          })
        }
      }
    }
  }
})

test('ties, maximum weights, budgets and compulsory audits stay exact',()=>{
  for (const weight of [0,1,1_000_000_000]) {
    const spec = panel(Array.from({length:5},()=>[weight,weight]),'roster',weight)
    const p = prepareBinaryReviews(spec)
    for (const fullAudit of [false,true]) for (let limit=0;limit<=4;limit++) {
      const row = {...request,fullAudit,limit}
      const {generation:_,...plan} = {...spec,...row}
      const general = new CertifiedReviewWaves(plan), fast = p.start(row)
      let replies = []
      for (;;) {
        const next = general.step(scope,replies)
        assert.deepEqual(fast.step(scope,replies),next)
        if (next.kind !== 'read') break
        replies = next.slots.map(i=>reply(i,i===1?null:i===4?0:1))
      }
    }
  }
})

test('binary plans isolate sessions, snapshot inputs and revoke a generation in flight',()=>{
  const spec = uniform(), p = prepareBinaryReviews(spec)
  spec.roster[0].weights[1] = 100
  assert.throws(()=>p.start({...request,generation:id(9)}))
  const a = p.start(request), b = p.start({...request,scope:id(8)})
  const read = a.step(scope)
  read.slots.reverse()
  assert.deepEqual(b.step(id(8)).slots,[1,2,3,4])
  assert.deepEqual(a.step(scope,[reply(1,null),reply(2,1),reply(3,2),reply(4)]),{kind:'decided',reference:1})
  assert.throws(()=>a.step(scope))
  assert.deepEqual(p.start(request).step(id(8)),{kind:'defer',reason:'scope'})
  p.retire()
  assert.deepEqual(b.step(id(8)),{kind:'defer',reason:'scope'})
  assert.throws(()=>p.start(request))
})

test('strict receipt contract closes on malformed or incomplete waves',()=>{
  const spec = uniform()
  assert.throws(()=>prepareBinaryReviews({...spec,options:3}))
  spec.roster[0].origin = spec.roster[1].origin
  assert.throws(()=>prepareBinaryReviews(spec))
  const p = prepareBinaryReviews(uniform())
  assert.throws(()=>p.start({...request,gold:1}))
  for (const replies of [[],[reply(1),reply(2),reply(3)]].concat(
    [reply(1,4),reply(2),{...reply(1),scope:id(8)},{...reply(1),answer:1},{...reply(1),tier:2},reply(1,null)]
      .map(first=>[first,reply(2,null),reply(3),reply(4)]))) {
    const run = p.start(request)
    run.step(scope)
    assert.throws(()=>run.step(scope,replies))
    assert.throws(()=>run.step(scope))
  }
})
