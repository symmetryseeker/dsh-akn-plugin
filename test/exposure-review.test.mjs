import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prepareExposureReview as prepare} from '../dist/client.js'

const id=n=>'sha256:'+String(n).padStart(64,'0')
const tag={scope:id(1),item:id(2),revision:id(3)}
const reviewers=[5,6,7].map(id)
const plan={...tag,receiver:id(4),reviewers,exposure:'before'}
const pair={...tag,receiver:id(4),prior:id(8),contextual:id(9)}
const active=()=>tag
const receipt=(reviewer,answer)=>({...tag,reviewer,record:reviewer,exposure:'before',answer})

test('equal or missing answers require no access and one decision only',()=>{
  for(const [prior,contextual,choice] of [[null,null,'missing'],[id(8),null,'prior'],
      [null,id(9),'contextual'],[id(8),id(8),'contextual']]) {
    const decide=prepare(plan)
    const r=decide({...pair,prior,contextual},active,()=>assert.fail('unexpected request'))
    assert.equal(r.reads,0)
    assert.equal(r.choice,choice)
    assert.throws(()=>decide(pair,active,receipt),/Closed/)
  }
})

test('all 64 vote patterns protect the receiver candidate set',()=>{
  for(let i=0;i<64;i++) {
    const ballots=reviewers.map((_,j)=>[null,id(8),id(9),id(10)][(i>>(2*j))&3])
    let n=0
    const r=prepare(plan)(pair,active,(...args)=>{
      assert.deepEqual(args,[reviewers[n]])
      return receipt(args[0],ballots[n++])
    })
    assert.equal(n,3)
    assert.equal(r.answer,ballots.filter(a=>a===id(8)).length>ballots.filter(a=>a===id(9)).length?id(8):id(9))
  }
})

test('fail closed on echo, duplication, provider substitution, revision drift or withdrawal',()=>{
  for(const bad of [id(4),id(5)]) assert.throws(()=>prepare({...plan,reviewers:[bad,id(5),id(6)]}))
  for(const change of [{scope:id(9)},{revision:id(9)},{item:id(9)},{reviewer:id(7)},
      {exposure:'same'},{record:id(88)},{grade:1}]) {
    assert.throws(()=>prepare(plan)(pair,active,k=>({...receipt(k,null),...change})))
  }
  assert.throws(()=>prepare(plan)({...pair,receiver:id(9)},active,receipt))
  for(let after=1;after<=3;after++) {
    let n=0
    assert.throws(()=>prepare(plan)(pair,()=>n===after?null:tag,k=>{
      n++
      return receipt(k,null)
    }))
    assert.equal(n,after)
  }
})
