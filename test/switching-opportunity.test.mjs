import {test} from 'node:test'
import assert from 'node:assert/strict'
import {auditSwitchingOpportunity as audit} from '../dist/client.js'
const id=i=>'sha256:'+String(i).padStart(64,'0')
const scope=id(1)
const unit=(i,g)=>({receiver:id(2),context:id(g),unit:id(i+10)})
const roster=[unit(0,0),unit(1,0),unit(2,1),unit(3,1)]
const make=(values=[4,-2,-3,2])=>({scope,kind:'paired-development',roster,
  receipts:values.map((v,i)=>({scope,unit:id(i+10),left:v,right:0,chosen:i<2?'right':'left'}))})
test('actual, visible and perfect-switch opportunities reconcile over all four-unit signed tables',()=>{
  for(let k=0;k<625;k++) {
    const values=roster.map((_,i)=>Math.floor(k/(5**i))%5-2)
    const a=audit(make(values))
    const cost=mask=>values.reduce((s,x,i)=>s+(mask&(1<<i)?x:0),0)
    assert.equal(a.fixed,Math.min(cost(0),cost(15)))
    assert.equal(a.contextual,Math.min(...[0,3,12,15].map(cost)))
    assert.equal(a.oracle,Math.min(...Array.from({length:16},(_,i)=>cost(i))))
    assert.equal(a.net,a.potential-a.regret)
    assert.equal(a.potential,a.visible+a.unavailable)
    assert.ok(a.constantWithinContext&&a.net<=a.visible&&a.visible<=a.potential)
  }
})
test('different receivers have independent fixed comparators and missing pairs cannot be imputed',()=>{
  const p=make()
  assert.equal(audit(p).potential,5)
  assert.equal(audit({...p,roster:roster.map((x,i)=>({...x,receiver:id(i)}))}).potential,0)
  const r=p.receipts
  assert.throws(()=>audit({...p,kind:'observational'}))
  assert.throws(()=>audit({...p,receipts:r.slice(1)}))
  assert.throws(()=>audit({...p,receipts:[r[1],...r.slice(1)]}))
  r[0].chosen='left'
  assert.equal(audit(p).constantWithinContext,false)
  r[0].scope=id(7)
  assert.throws(()=>audit(p))
})
