import assert from 'node:assert/strict'
import {test} from 'node:test'
import {audit,compile,arms} from './route.mjs'
import {buildCalls,parse} from './prompts.mjs'

const support=Array.from({length:4},(_,node)=>({node,uid:'s'+node,text:['fare bus','park ticket','offices','flower pot'][node]}))
const query={uid:'q',node:0,text:'park ticket'}
const pool={support,queries:[query]}
const [row]=compile(pool,0)
const labels=[...Array.from({length:150},(_,i)=>'L'+i),'oos']
const history=new Map(support.map(r=>[r.uid,{...r,pool:0,guess:11,verified:12}]))
test('seven arms share a frozen blind route and a one-record budget',()=>{
  assert.deepEqual(compile({support:support.map(r=>({...r,gold:6})),queries:[{...query,gold:150}]},0),[row])
  audit([pool],[row])
  assert.equal(row.cards.local,null)
  assert.equal(row.cards.network,'s1')
  assert.equal(row.directoryPeer,1)
  assert.equal(row.cards.raw,row.cards.network)
  assert.equal(row.cards.localRaw,row.cards.local)
  assert.equal(arms.length,7)
  assert.throws(()=>audit([pool],[{...row,cards:{...row.cards,raw:'s2'}}]))
  assert.throws(()=>audit([pool],[{...row,cards:{...row.cards,random:'another-pool'}}]))
  assert.throws(()=>audit([pool,pool],[row]))
})
test('identical calls are paired, unknown feedback cannot be silently replaced',()=>{
  const calls=buildCalls(labels,query,row,history)
  assert.equal(calls.length,3)
  assert.deepEqual(calls.flatMap(x=>x.arms).sort(),[...arms].sort())
  assert.ok(calls.some(x=>x.note.endsWith('011')&&x.arms.includes('raw')))
  assert.ok(calls.some(x=>x.note.endsWith('012')&&x.arms.includes('network')))
  assert.deepEqual(buildCalls(labels,{...query,gold:20},row,history),calls)
  assert.throws(()=>buildCalls(labels,query,row,new Map()))
  const corrected=new Map([...history].map(([k,v])=>[k,{...v,guess:v.verified}]))
  assert.equal(buildCalls(labels,query,row,corrected).length,2)
  for(const x of ['','151','1.','A','0 1','-1'])assert.equal(parse(x),-1)
  for(const x of ['000','002','150',' 50 '])assert.equal(parse(x),Number(x))
})
