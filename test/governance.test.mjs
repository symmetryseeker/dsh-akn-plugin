import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkRevision, RevisionBudget } from '../packages/client/src/governance.ts'
import { fit, combine, plurality, revisionGate } from '../scripts/studies/science/policy.mjs'
import { governanceKey, injectGovernedRevision } from '../dist/client.js'
const v={scope:'ARC',subject:'rule',revision:1,content:'Use conservation',digest:'v1'}
const a={...v,witness:'a',upstream:'A',validUntil:5,withdrawn:false}
const b={...a,witness:'b',upstream:'B'}
test('content, lineage, revision, expiry and withdrawal bind a receipt to what was used',()=>{
  assert.equal(checkRevision(v,[a,b],4),'matched')
  assert.equal(checkRevision({...v,content:'different'},[a,b],4),'conflict')
  assert.equal(checkRevision(v,[a,b,{...a,withdrawn:true}],4),'withdrawn')
  assert.equal(checkRevision(v,[a,b,{...b,revision:2}],4),'stale')
  assert.equal(checkRevision(v,[a,b],5),'missing')
  for(const x of [a,{...b,upstream:'A'},{...b,scope:'other'}]){
    assert.equal(checkRevision(v,[a,x],4),'missing')
  }
  assert.throws(()=>checkRevision(v,[a],4,0))
})
test('risk credit cannot be multiplied by forwarding, settlement is once only',()=>{
  const budget=new RevisionBudget(4)
  budget.register('base')
  budget.register('derivative',['base'])
  assert.throws(()=>budget.register('base'))
  for(const key of ['base','derivative'])budget.review(key,'matched','eligible')
  assert.ok(budget.reserve('one','base',3))
  assert.ok(!budget.reserve('two','derivative',2))
  budget.settle('one',1,false)
  assert.equal(budget.available,3)
  assert.throws(()=>budget.settle('one',0,false))
  assert.ok(budget.reserve('two','derivative',3))
  budget.settle('two',3,true)
  assert.equal(budget.available,0)
  assert.equal(budget.canUse('derivative'),false)
})
test('a withdrawn ancestor freezes descendants while an unrelated revision continues',()=>{
  const budget=new RevisionBudget(10)
  for(const [k,p] of [['root',[]],['child',['root']],['grandchild',['child']],['other',[]]]){
    budget.register(k,p)
    budget.review(k,'matched','eligible')
  }
  budget.review('root','missing','shadow')
  assert.equal(budget.canUse('grandchild'),false)
  budget.review('root','matched','eligible')
  assert.ok(budget.canUse('grandchild'))
  budget.review('root','withdrawn','eligible')
  budget.review('child','matched','eligible')
  assert.equal(budget.reserve('three','grandchild',1),false)
  assert.ok(budget.canUse('other'))
  assert.throws(()=>budget.register('new',['child']))
})
test('shadow hints cannot acquire a second witness by replay, or bypass a veto',()=>{
  const p={ds:'s',experienceId:'i',revision:1,digest:'d',advice:'advice',id:'x'}
  assert.ok(revisionGate(p,'eligible'))
  for(const m of ['split','revoke','duplicate'])assert.equal(revisionGate(p,'eligible',m),false)
  assert.equal(revisionGate(p,'shadow'),false)
  assert.equal(revisionGate(p,'rollback'),false)
})
test('plurality ties preserve the recipient, validation selects routes without reading test labels',()=>{
  assert.equal(plurality('ABBA',[0,1,2,3],1),'B')
  assert.equal(combine('BBAC',[0,1,2,3],2,3),'A')
  const dev=['ai2_arc','openbookqa'].flatMap(ds=>Array.from({length:48},()=>({ds,split:'validation',gold:'B',self:'ABAB',peer:'BABA'})))
  const poisoned={ds:'ai2_arc',split:'test',get gold(){throw Error('test leak')}}
  assert.deepEqual(fit([...dev,poisoned],[]),fit(dev,[]))
})

test('built client checks the actual context immediately before injection and reserves loss capacity', async()=>{
  const ref={experienceId:'urn:aen:example',revision:1,digest:'sha256:'+'1'.repeat(64)}
  const scope='science', key=governanceKey(scope,ref)
  const sections={recipe:'review'}
  const delivered=[],observed=[]
  const input={
    plan:{planId:'p',digest:'sha256:'+'2'.repeat(64),totalBudget:{estimatedMaxTokens:100},
      selections:[{experienceRef:ref,sections:['recipe'],maxEstimatedTokens:50}]},
    source:{read:async()=>({experienceRef:ref,sections})},
    async inject(payload){delivered.push(payload);return {injectedSections:['recipe']}},
    record(o){observed.push(o)},
  }
  const receipts=[a,b].map(r=>({...r,subject:ref.experienceId,scope,digest:ref.digest,
    validUntil:Date.now()+60000,content:JSON.stringify(sections)}))
  const blocks=['x','y'].map(blockId=>({blockId,corrected:1,regressed:0,extraCost:0,hardFailure:false}))
  const ledger=new RevisionBudget(2)
  ledger.register(key)
  const policy={scope,ledger,exposureId:'first',maximumLoss:2,values:{correction:1,regression:3},
    async lookup(k){assert.equal(k,key);return {receipts,blocks}}}
  await injectGovernedRevision(input,policy)
  assert.equal(delivered.length,1)
  assert.equal(observed.length,1)
  assert.equal(ledger.available,0)
  await assert.rejects(injectGovernedRevision(input,{...policy,exposureId:'second'}),/refused/)
  ledger.settle('first',0,false)
  sections.recipe='different text, same revision'
  await assert.rejects(injectGovernedRevision(input,{...policy,exposureId:'third'}),/conflict/)
  assert.equal(ledger.available,2)
  assert.equal(ledger.canUse(key),false)
  assert.equal(delivered.length,1)
})
