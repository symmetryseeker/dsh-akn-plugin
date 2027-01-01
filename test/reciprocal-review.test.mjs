import assert from 'node:assert/strict'
import {test} from 'node:test'
import {prepareReciprocalReview as prepare} from '../dist/client.js'

const id=i=>'sha256:'+String(i).padStart(64,'0')
const tag={scope:id(1),item:id(2),revision:id(3)}
const plan={...tag,receiver:id(4),peer:id(5),preferred:id(5),policy:'exchange'}
const signal={...tag,source:id(4),first:[1,1]}
const active=()=>tag
const read=source=>({...tag,source,last:[2,2]})

test('matching samples from one issuer still allow a second source and a single read',()=>{
  const decide=prepare(plan)
  let calls=0
  const r=decide(signal,false,active,s=>{calls++;assert.equal(s,id(5));return read(s)})
  assert.equal(calls,1)
  assert.equal(r.reason,'single-issuer-agreement')
  assert.equal(r.issuers,2)
  assert.equal(r.answer,2)
  assert.throws(()=>decide(signal,false,active,read))
  assert.equal(prepare({...plan,policy:'local-ties'})(signal,false,active,read).answer,1)
})

test('declined exchange remains private and a valid disagreement cannot be suppressed',()=>{
  const d=()=>prepare({...plan,policy:'disagreement'})
  assert.equal(d()(signal,false,active,s=>{assert.equal(s,id(4));return read(s)}).shared,false)
  let reads=0
  assert.throws(()=>d()(signal,true,active,()=>{reads++}))
  assert.throws(()=>d()({...signal,first:[0,0]},false,active,()=>{reads++}))
  assert.equal(reads,0)
  assert.equal(d()({...signal,first:[0,0]},true,active,read).answer,2)
  assert.equal(prepare(plan)({...signal,first:[0,0]},true,active,
    s=>({...read(s),last:[0,0]})).answer,0)
})

test('reject stale scopes, invalid issuers, substituted reports and reentrant reads',()=>{
  for(const alter of [{preferred:id(6)},{peer:id(4)}]) assert.throws(()=>prepare({...plan,...alter}))
  const revoked=prepare(plan)
  let live=true
  assert.throws(()=>revoked(signal,true,()=>live?tag:null,s=>{live=false;return read(s)}))
  assert.throws(()=>revoked(signal,true,active,read))
  for(const extra of [{revision:id(9)},{item:id(9)},{scope:id(0)},{source:id(4)},{gold:2},{last:[1,9]}])
    assert.throws(()=>prepare(plan)(signal,false,active,s=>({...read(s),...extra})))
  const decide=prepare(plan)
  assert.throws(()=>decide(signal,true,active,()=>decide(signal,true,active,read)))
})

test('priority breaks ties only and a preferred source may abstain',()=>{
  const raw={...signal,first:[3,3]}
  const split=s=>({...read(s),last:[1,2]})
  assert.equal(prepare(plan)(raw,false,active,split).answer,3)
  assert.equal(prepare({...plan,policy:'preferred-only'})(raw,false,active,split).answer,1)
  assert.equal(prepare({...plan,policy:'preferred-only'})(raw,false,active,
    s=>({...read(s),last:[0,0]})).answer,0)
})
