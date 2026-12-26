import assert from 'node:assert/strict'
import {test} from 'node:test'
import {chooseCorroboratedValue} from '../packages/client/src/consensus.ts'
import {assessTransferUtility} from '../packages/client/src/utility.ts'
import {inbox,makePacket,parse,solve} from '../scripts/studies/transfer/design.mjs'

const evidence=(origin,id,value='2')=>({scope:'repo:v2',subject:'A',origin,evidence:id,value,verified:true,withdrawn:false})
const vote=xs=>chooseCorroboratedValue('repo:v2','A',xs)
const a=evidence('A','1'),b=evidence('B','2'),c=evidence('C','3','1'),d=evidence('D','4','1')

test('duplicate paths, same incident and same author cannot create corroboration',()=>{
  for(const rows of [[a,a,a],[a,{...a,origin:'B'}],[a,{...a,evidence:'3'}]]){
    assert.equal(vote(rows).decision,'local')
  }
  assert.equal(vote([a,b]).value,'2')
})
test('scope, verification, withdrawal, disagreement and origin equivocation',()=>{
  for(const change of [{verified:false},{scope:'repo:v1'},{subject:'B'},{withdrawn:true}]){
    assert.equal(vote([a,{...b,...change}]).decision,'local')
  }
  assert.equal(vote([a,b,{...a,withdrawn:true},a]).decision,'local')
  assert.equal(vote([a,b,c,d]).reason,'conflict')
  assert.equal(vote([a,b,{...a,evidence:'5',value:'3'}]).decision,'local')
  assert.equal(vote([a,b,c,c,c]).value,'2')
  assert.deepEqual(vote([a,b,c]),vote([c,b,a]))
})
test('correlated false reports are a remaining risk, two sources are no truth oracle',()=>{
  assert.equal(vote([c,d,a]).value,'1')
})
test('network preserves local coverage and checks shared cases independently of arrival order',()=>{
  const t={scope:'s',repo:'demo',step:1,stale:2,queues:['4','1','3','2'],labels:['a','b','c','d'],
    history:Array.from({length:4},(_,i)=>[i,(i+3)%4].map(k=>({id:i+'-'+k,component:k,cue:['sum','plot']})))}
  const packets=t.history.map((_,i)=>({...makePacket(t,i,['A1','C2']),digest:'sha256:'+String(i).repeat(64)}))
  const g=inbox(t,packets)
  assert.equal(g.events.length,12)
  for(const {tables} of g.nodes){
    assert.equal(tables.local.filter(x=>x.value==='?').length,2)
    assert.equal(tables.hop.filter(x=>x.value==='?').length,1)
    assert.deepEqual(tables.verified.map(x=>x.value),t.queues)
    assert.notEqual(tables.flood[2].value,t.queues[2])
    assert.ok(tables.verified.every(x=>x.support.length===2))
    const prompt=target=>solve(t,0,tables.verified,[{text:'Example',component:target}]).id
    assert.equal(prompt(1),prompt(3))
  }
  assert.deepEqual(parse('A2 B3',2),['A2','B3'])
  assert.deepEqual(parse('A2, B3',2),['',''])
  assert.deepEqual(parse('A2',2),['',''])
})
test('regressions and marginal costs can reverse a positive raw score',()=>{
  const block=(blockId,corrected,regressed,extraCost=0,hardFailure=false)=>({blockId,corrected,regressed,extraCost,hardFailure})
  const assess=blocks=>assessTransferUtility(blocks,{correction:1,regression:3})
  assert.equal(assess([block('a',4,2)]).decision,'rollback')
  assert.equal(assess([block('a',3,0,4)]).decision,'rollback')
  assert.equal(assess([block('a',4,0),block('b',1,1)]).decision,'shadow')
  assert.equal(assess([block('a',4,0),block('b',4,1)]).decision,'eligible')
  assert.equal(assess([block('a',9,0,0,true),block('b',6,0)]).decision,'rollback')
  assert.equal(assess([]).decision,'shadow')
  assert.throws(()=>assess([block('a',4,0),block('a',4,0)]))
  assert.throws(()=>assess([block('a',4,-1)]))
})
