import assert from 'node:assert/strict'
import test from 'node:test'
import {chooseValidatedRoute} from '../packages/client/src/route.ts'

function route(id, select='1000', confirm='1000') {
  const rows=(s,p)=>Array.from(s,(v,i)=>({taskId:p+i,ok:v==='1',valid:v!=='?',available:i<2}))
  return {id,selection:rows(select,'s'),confirmation:rows(confirm,'c')}
}

test('route keeps baseline on ties, higher invalid count or a worse score',()=>{
  for(const x of ['1000','11?1','0000']){
    const r=chooseValidatedRoute(route('base'),[route('tip',x)])
    assert.equal(r.selected,'base')
    assert.equal(r.reason,'no_gain')
  }
})
test('a gain in deferring cannot hide a loss of file hits in confirmation',()=>{
  const r=chooseValidatedRoute(route('base'),[route('tip','1110','0011')])
  assert.equal(r.confirmation.gain,1)
  assert.equal(r.confirmation.actionGain,-1)
  assert.equal(r.reason,'rollback')
  assert.equal(r.selected,'base')
})
test('a rejection rolls back without trying other candidates on confirmation',()=>{
  const a=route('a','1110','100?'), b=route('b','1100','1111')
  const x=chooseValidatedRoute(route('base'),[a,b])
  assert.equal(x.proposed,'a')
  assert.equal(x.selected,'base')
  assert.equal(x.reason,'rollback')
})
test('paired improvement confirms, independent of candidate and row order',()=>{
  const a=route('a','1110','1001'), b=route('b','1011','1111')
  const decision=chooseValidatedRoute(route('base'),[b,a])
  assert.equal(decision.selected,'a')
  assert.equal(decision.reason,'confirmed')
  a.selection.reverse()
  assert.deepEqual(chooseValidatedRoute(route('base'),[a,b]),decision)
})
test('overlap, missing pairs, duplicate ids, impossible outcomes and missing classes fail closed',()=>{
  const base=route('base'),tip=route('tip','1100')
  const check=(b,c)=>assert.throws(()=>chooseValidatedRoute(b,c))
  check({...base,confirmation:base.selection},[tip])
  check(base,[{...tip,selection:tip.selection.slice(1)}])
  check(base,[tip,tip])
  check(base,[{...tip,selection:tip.selection.map(x=>({...x,available:false}))}])
  check(base,[{...tip,confirmation:tip.confirmation.map(x=>({...x,valid:false}))}])
  check({...base,selection:base.selection.map(x=>({...x,available:true}))},[])
})
