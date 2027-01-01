import assert from 'node:assert/strict'
import {test} from 'node:test'
import {matchAnswerCoverage} from '../packages/evaluation/src/matched-coverage.ts'
import {prepareFallbackConfirmation as prepare} from '../dist/client.js'

const id=n=>'sha256:'+String(n).padStart(64,'0')
const tag={scope:id(1),revision:id(2),item:id(3)}
const plan={...tag,proposer:id(4),reviewer:id(5)}
const proposal=answers=>({...tag,origin:id(4),samples:answers.map((a,j)=>({record:id(10+j),answer:a?id(a):null}))})
const reply=(candidate,n)=>({...tag,origin:id(5),candidate,
  checks:Array.from({length:4},(_,j)=>({record:id(20+j),agrees:j<n}))})
const active=()=>tag

test('silence without crossing the edge on absent or unsupported proposals',()=>{
  for(const [answers,why] of [[[0,0,0,0],'missing'],[[6,7,8,9],'local-split']]){
    const r=prepare(plan)(proposal(answers),active,()=>assert.fail('unexpected read'))
    assert.equal(r.answer,null)
    assert.equal(r.reads,0)
    assert.equal(r.reason,why)
    assert.equal(r.confirmations,null)
  }
})

test('only the original proposal can be confirmed and all 25 support cells are covered',()=>{
  for(let l=0;l<=4;l++) for(let x=0;x<=4;x++){
    let calls=0
    const v=proposal(Array.from({length:4},(_,j)=>j<l?6:0))
    const d=prepare(plan)
    const r=d(v,active,(reviewer,candidate)=>{
      calls++
      assert.equal(reviewer,id(5))
      return reply(candidate,x)
    })
    assert.equal(calls,Number(l>=2))
    assert.equal(r.answer,l>=2&&x>=2?id(6):null)
    assert.throws(()=>d(v,active,()=>reply(id(6),4)))
  }
  assert.equal(prepare(plan)(proposal([8,6,6,8]),active,(_,c)=>reply(c,2)).answer,id(8))
})

test('refuse sample replay, swapped candidates, revocation and reviewer substitution',()=>{
  assert.throws(()=>prepare({...plan,reviewer:id(4)}))
  const v=proposal([6,6,7,0])
  for(const field of ['scope','revision','item','origin','candidate','answer'])
    assert.throws(()=>prepare(plan)(v,active,(_,c)=>({...reply(c,3),[field]:id(100)})))
  for(const reused of [id(10),id(20)]) assert.throws(()=>prepare(plan)(v,active,(_,c)=>{
    const r=reply(c,4)
    r.checks[1].record=reused
    return r
  }))
  let live=true
  const d=prepare(plan)
  assert.throws(()=>d(v,()=>live?tag:null,(_,c)=>{live=false;return reply(c,2)}))
  assert.throws(()=>d(v,active,(_,c)=>reply(c,2)))
})

test('coverage budget uses a common inclusion fraction across all tied strata',()=>{
  const groups=[{score:1,size:3},{score:3,size:2},{score:1,size:5},{score:0,size:1}]
  const f=matchAnswerCoverage({quota:4,groups})
  assert.deepEqual(f,[{take:2,total:8},{take:2,total:2},{take:2,total:8},{take:0,total:1}])
  assert.deepEqual(matchAnswerCoverage({quota:0,groups:[]}),[])
  for(const quota of [12,-1,.5]) assert.throws(()=>matchAnswerCoverage({quota,groups}))
  assert.throws(()=>matchAnswerCoverage({quota:1,groups:[{score:2,size:2,correct:1}]}))
  for(let quota=0;quota<=11;quota++){
    const a=matchAnswerCoverage({quota,groups})
    assert.equal(a.reduce((n,g,i)=>n+groups[i].size*g.take/g.total,0),quota)
  }
})
