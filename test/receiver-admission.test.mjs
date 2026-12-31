import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prepareReceiverAdmission} from '../dist/client.js'

const id=n=>'sha256:'+String(n).padStart(64,'0')
const generation=id(9),scope=id(10)
function inputs() {
  const roster=Array.from({length:5},(_,i)=>({origin:id(i),weight:800000}))
  const validation=[0,1,2].flatMap(t=>roster.map((_,i)=>({
    item:id(20+t),cluster:id(30+t),receiver:i,generation,reads:4,
    before:i===1,after:i===0 || (i===2 && t===0),changed:i<2 || (i===2 && t===0),
  })))
  return {generation,roster,fitClusters:[id(18)],validation}
}
const request={scope,generation,cluster:id(60),receiver:0,valid:true}

test('separate validation gate declines costly and uncertain peers without a read',()=>{
  const raw=inputs()
  const policy=prepareReceiverAdmission(raw)
  assert.deepEqual(policy.evidence.map(x=>x.admit),[true,false,false,false,false])
  assert.ok(policy.evidence[2].mean>0 && policy.evidence[2].lower<0)
  assert.equal(policy.evidence[0].mean,994.5)
  raw.roster[0].weight=0
  const silent=policy.start({...request,receiver:1})
  assert.equal(silent.enabled,false)
  assert.deepEqual(silent.step(scope),{kind:'decided',reference:1})
  assert.throws(()=>silent.step(scope))
  const run=policy.start(request)
  assert.equal(run.enabled,true)
  assert.deepEqual(run.step(scope),{kind:'read',slot:1})
  policy.retire()
  assert.deepEqual(run.step(scope,{scope,slot:1,sameAs:0,tier:1}),{kind:'defer',reason:'scope'})
  assert.throws(()=>policy.start(request))
})

test('admission blocks missing, replayed, inconsistent or out-of-scope validation',()=>{
  for (const corrupt of [
    r=>r.validation.pop(),r=>r.validation.push(r.validation[0]),
    r=>r.validation[0].cluster=id(18),r=>r.validation[0].generation=id(0),
    r=>r.validation[0].cluster=id(45),r=>r.validation[0].changed=false,
    r=>r.validation[0].reads=0,r=>r.roster[0].origin=id(1),
    r=>r.validation.forEach(x=>x.cluster=id(44)),
  ]) {
    const p=inputs()
    corrupt(p)
    assert.throws(()=>prepareReceiverAdmission(p))
  }
  const gate=prepareReceiverAdmission(inputs())
  for (const extra of [{cluster:id(30)},{cluster:id(18)},{gold:true},{generation:id(10)}])
    assert.throws(()=>gate.start({...request,...extra}))
  assert.deepEqual(gate.start(request).step(null),{kind:'defer',reason:'scope'})
  const declined=gate.start({...request,receiver:1})
  assert.throws(()=>declined.step(scope,{scope,slot:0,tier:1,sameAs:1}))
  assert.throws(()=>declined.step(scope))
})
