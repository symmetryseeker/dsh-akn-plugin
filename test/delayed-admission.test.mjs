import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prepareDelayedAdmission} from '../dist/client.js'

const id=n=>'sha256:'+String(n).padStart(64,'0')
const scope=id(9)
const flat={valid:1,gains:0,losses:0,changed:0,reads:1}
const good={...flat,gains:1,changed:1}, bad={...flat,losses:1,changed:1}
const invalid={...flat,valid:0,reads:0}
const record=(n,a=flat,b=good)=>({scope,cluster:id(n),size:1,receivers:[a,b,flat,invalid,flat]})
const spec=()=>({scope,fit:[id(1)],prior:[record(2),record(3)],delay:2,probeItemLimit:2,
  schedule:[0,1,2,3,4].map(t=>({cluster:id(10+t),probe:t===0||t===2,size:1}))})
const packet=(tick,receipt=null)=>({scope,tick,cluster:id(10+tick),receipt})

test('disjoint delayed probes can resume a skipped receiver and revoke an active one',()=>{
  const plan=spec(), gate=prepareDelayedAdmission(plan)
  plan.schedule[0].size=123
  assert.equal(gate.reserved,2)
  assert.deepEqual(gate.initial.map(x=>x.enabled),[false,true,false,false,false])
  const run=(t,r)=>gate.next(scope,packet(t,r)).current
  assert.deepEqual(run(0),gate.initial)
  assert.deepEqual(run(1),gate.initial)
  const first=run(2,record(10,good,bad))
  assert.equal(first[0].enabled,false)
  assert.equal(first[1].enabled,false)
  assert.deepEqual(run(3),first)
  const last=run(4,record(12,good,bad))
  assert.equal(last[0].enabled,true)
  assert.equal(last[3].n,0)
  assert.equal(gate.initial[0].enabled,false)
  assert.throws(()=>run(5))
})

test('reject overlapping cohorts, over-budget probes and impossible validation ledgers',()=>{
  for(const patch of [{fit:[id(10)]},{fit:[id(2)]},{probeItemLimit:1},{delay:0},
    {prior:[record(3),record(3)]},{prior:[record(2),record(3,{...good,reads:0})]},
    {prior:[record(2),record(3,{...good,valid:2})]}])
    assert.throws(()=>prepareDelayedAdmission({...spec(),...patch}))
})

test('early, partial, missing, stale, replayed or mis-scoped feedback closes admission',()=>{
  for(const receipt of [null,record(12),{...record(10),size:2},{...record(10),scope:id(7)},
    {...record(10),receivers:[good]},{...record(10),gold:0}]) {
    const run=prepareDelayedAdmission(spec())
    run.next(scope,packet(0))
    run.next(scope,packet(1))
    assert.throws(()=>run.next(scope,packet(2,receipt)))
    assert.throws(()=>run.next(scope,packet(2,record(10))))
  }
  for(const e of [packet(0,record(10)),packet(1),{...packet(0),gold:1}])
    assert.throws(()=>prepareDelayedAdmission(spec()).next(scope,e))
  const expired=prepareDelayedAdmission(spec())
  assert.throws(()=>expired.next(null,packet(0)))
  assert.throws(()=>expired.next(scope,packet(0)))
  const run=prepareDelayedAdmission(spec())
  run.next(scope,packet(0))
  assert.throws(()=>run.next(scope,packet(0)))
  const retired=prepareDelayedAdmission(spec())
  retired.retire()
  assert.throws(()=>retired.next(scope,packet(0)))
})
