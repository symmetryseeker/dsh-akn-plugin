import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prepareScheduleAudit as prepare} from '../dist/client.js'

const shop=()=>({routes:[[0,1],[1,0]],times:[[3,2],[4,1]]})
const fast=[[0,1],[1,0]], slow=[[0,1],[0,1]]
const offer=(s,source,attempt,order)=>({scope:s.scope,source,attempt,order})

test('earliest makespan follows machine and job precedence, including zero duration',()=>{
  const input=shop(), s=prepare(input)
  input.times[0][1]=0
  assert.equal(s.verify(offer(s,1,0,fast)).makespan,6)
  assert.equal(s.verify(offer(s,1,0,slow)).makespan,10)
  const z=prepare(input)
  assert.notEqual(z.scope,s.scope)
  assert.equal(z.verify(offer(z,1,0,fast)).makespan,5)
  assert.throws(()=>s.verify(offer(z,1,0,fast)))
})

test('malformed, cyclic and self-scored offers do not issue receipts',()=>{
  const s=prepare(shop())
  for(const order of [[[1,0],[0,1]], [[0,0],[1,0]], [[0],[1,0]], [[0,1]], [[0,2],[1,0]]])
    assert.throws(()=>s.verify(offer(s,0,0,order)))
  assert.throws(()=>s.verify({...offer(s,0,0,slow),makespan:0}))
  assert.throws(()=>prepare({routes:[[0,0]],times:[[1,2]]}))
  assert.throws(()=>prepare({...shop(),times:[[1,2],[1]]}))
})

test('a faster unfamiliar plan is distinguishable from familiar local plans',()=>{
  const s=prepare(shop())
  const candidates=[s.verify(offer(s,0,1,slow)),s.verify(offer(s,0,0,slow)),
    s.verify(offer(s,1,2,fast)),s.verify(offer(s,2,3,fast))]
  const r=s.review(0,candidates)
  assert.equal(r.selected,candidates[2])
  assert.equal(r.restricted,candidates[1])
  assert.equal(r.novel,true)
  candidates[0]=s.verify(offer(s,0,1,fast))
  assert.equal(s.review(0,candidates).selected,candidates[0])
  assert.equal(s.review(0,candidates).novel,false)
})

test('windows refuse duplicates, forged or cross-audit receipts and missing local proposals',()=>{
  const s=prepare(shop()), z=prepare(shop())
  const window=[0,1,2,3].map(i=>s.verify(offer(s,1,i,fast)))
  assert.throws(()=>s.review(2,window))
  assert.throws(()=>s.review(1,window.slice(0,3)))
  assert.throws(()=>{window[0].makespan=1})
  for(const bad of [window[1],{...window[0]},z.verify(offer(z,1,0,fast)),
    s.verify(offer(s,1,1,slow))]) assert.throws(()=>s.review(1,[bad,...window.slice(1)]))
})
