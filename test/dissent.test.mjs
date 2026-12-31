import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prepareDissentReview} from '../dist/client.js'
import {classify} from '../scripts/studies/dissent/conditions.mjs'

const digest=x=>'sha256:'+String(x).padStart(64,'0')
const scope=digest(0),revision=digest(6),task=digest(7)
const plan={scope,revision,origins:[1,2,3,4,5].map(digest)}
const query=xs=>({scope,revision,task,kind:'common',
  votes:xs.map((answer,source)=>({source,prompt:0,answer}))})

test('a unique surviving peer can overrule two copies of a refuted answer',()=>{
  const p=prepareDissentReview(plan,(_,x)=>x===0?'refuted':x===3?'unknown':'possible')
  const d=p.decide(scope,query([0,0,1]))
  assert.deepEqual([d.majority,d.veto,d.chosen,d.reason],[0,0,2,'single-survivor'])
  assert.equal(p.decide(scope,query([0,1,1])).reason,'agreement')
  assert.equal(p.decide(scope,query([1,2,2])).chosen,0)
  assert.equal(p.decide(scope,query([0,1,2])).chosen,0)
  assert.equal(p.decide(scope,query([0,3,1])).reason,'unverified')
})

test('no correct initial answer is replaced if rejection is sound',()=>{
  for (const x of [0,1,2]) for (const y of [0,1,2]) for (let mask=0; mask<8;mask++) {
    const p=prepareDissentReview(plan,(_,a)=>mask&(1<<a)?'refuted':'possible')
    const votes=[0,x,y]
    const d=p.decide(scope,query(votes))
    if (!(mask&1)) assert.equal(d.chosen,0)
    if (d.chosen!==0) assert.equal(mask&(1<<votes[d.chosen]),0)
    if (d.veto!==0) assert.equal(d.chosen,d.veto)
  }
})

test('invalid scope, forged grades, duplicate peers, shifted prompts and revocation fail closed',()=>{
  assert.throws(()=>prepareDissentReview({...plan,origins:Array(5).fill(scope)},()=>{}))
  for (const mutate of [r=>r.revision=task,r=>r.scope=task,r=>r.votes[2].hit=true,
    r=>r.votes[1].source=0,r=>r.votes[0].prompt=1,r=>r.kind='private']) {
    const r=query([0,1,2]),p=prepareDissentReview(plan,()=> 'possible')
    mutate(r)
    assert.throws(()=>p.decide(scope,r))
    assert.throws(()=>p.decide(scope,query([0,1,2])))
  }
  const p=prepareDissentReview(plan,()=>{p.retire();return 'possible'})
  assert.throws(()=>p.decide(scope,query([0,1,2])))
  assert.throws(()=>p.decide(scope,query([0,1,2])))
})

test('structural checks reject contradictions without resolving plausible alternatives',()=>{
  const rule=[5,1,6,4],result=[8,1,9,4]
  assert.equal(classify(0,[result,result],rule),'possible')
  assert.equal(classify(0,[result,result],[5,6,1,4]),'segments')
  assert.equal(classify(1,[rule,rule,rule,rule,result],[6,1,5,4]),'options')
  const t=[rule,[5,8],[6,9]]
  assert.equal(classify(2,t,result),'possible')
  assert.equal(classify(2,t,[9,1,8,4]),'possible')
  assert.equal(classify(2,t,[9,1,9,4]),'counts')
  assert.equal(classify(2,t,[8,4,9,1]),'operators')
})
