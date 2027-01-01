import assert from 'node:assert/strict'
import {test} from 'node:test'
import {auditUncertaintyReview as audit} from '../packages/evaluation/src/uncertainty.ts'

const t = (correct, wrong, unresolved) => ({correct, wrong, unresolved})
const panel = (a,b) => ({
  blocks:['a'], pairs:[{block:'a',baseline:a,candidate:b}],
  minimumGainBps:200, reviewLimitPerBlock:2,
})

test('dropping errors need not increase completions, and unused capacity cannot move across blocks',()=>{
  const p=panel(t(0,10,0),t(0,0,10))
  p.blocks.push('b')
  p.pairs.push({block:'b', baseline:t(10,0,0),candidate:t(10,0,0)})
  const {observed:o,hypothetical:h}=audit(p)
  assert.deepEqual(o.transitions.wrongToUnresolved,[10,10])
  assert.deepEqual(o.transitions.newCorrect,[0,0])
  assert.equal(h.candidateReviews,2)
  assert.equal(h.commonAccuracyPct[0],20)
  assert.deepEqual(h.unknownQuality.deltaWrong,[-10,-8])
  assert.deepEqual(audit({...p,reviewLimitPerBlock:0}).hypothetical.commonAccuracyPct,[])
})

test('both arms receive review, so feasibility can require an upper bound on quality',()=>{
  const p=panel(t(0,0,10),t(1,0,9))
  const {hypothetical:h}=audit({...p,reviewLimitPerBlock:10})
  assert.deepEqual(h.perfect,{deltaCorrect:0,deltaWrong:0})
  assert.deepEqual(h.commonAccuracyPct,Array.from({length:81},(_,i)=>i))
  const unsafe=panel(t(0,0,10),t(1,1,8))
  assert.deepEqual(audit(unsafe).hypothetical.commonAccuracyPct,[])
})

test('reject mismatched denominators, unknowns and incomplete or duplicate rosters',()=>{
  const p=panel(t(0,1,2),t(1,2,0))
  for(const invalid of [
    {...p,blocks:['a','b']},{...p,blocks:['a','a']},{...p,blocks:['b']},
    {...p,pairs:[...p.pairs,...p.pairs]}, {...p,minimumGainBps:1.1},
    panel(t(0,0,0),t(0,0,0)), panel(t(1,2,3),t(1,2,4)),
    panel(t(1,-1,3),t(1,2,0)), panel(t(0,1,null),t(1,2,0)),
    panel({...t(0,1,2),abstain:0},t(1,2,0)),
  ]) assert.throws(()=>audit(invalid))
})

test('each marginal bound matches all possible assignments of three labelled recipients',()=>{
  const states=Array.from({length:27},(_,i)=>[i%3, Math.floor(i/3)%3,Math.floor(i/9)])
  const totals=s=>t(...[0,1,2].map(k=>s.filter(x=>x===k).length))
  const groups=new Map()
  for(const a of states) for(const b of states) {
    const key=JSON.stringify([totals(a),totals(b)])
    const rows=groups.get(key)??[]
    const count=(x,y)=>a.filter((k,i)=>(x===null?k!==0:k===x)&&b[i]===y).length
    rows.push({newCorrect:count(null,0),wrongToCorrect:count(1,0),correctToWrong:count(0,1),
      wrongToUnresolved:count(1,2),correctToUnresolved:count(0,2)})
    groups.set(key,rows)
  }
  assert.equal(groups.size,100)
  for(const [key,rows] of groups) {
    const bounds=audit(panel(...JSON.parse(key))).observed.transitions
    for(const k in rows[0]) {
      const values=rows.map(r=>r[k])
      assert.deepEqual(bounds[k],[Math.min(...values),Math.max(...values)])
    }
  }
})
