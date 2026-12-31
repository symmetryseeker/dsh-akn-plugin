import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prepareQuotaReview} from '../dist/client.js'

const id=v=>'sha256:'+String(v).padStart(64,'0')
const scope=id(0),item=id(99),ids=[0,1,2,3,4]
const first={label:0,surprise:0}
const row=n=>({topic:0,group:id(n),matrix:ids.map(i=>[0,1,2].map(()=>
  ({surprise:0,label:Number(i>0),hit:i>0})))})
const plan=()=>({scope,origins:ids.map(i=>id(i+1)),train:[row(9)],
  gate:Array.from({length:20},(_,i)=>row(i+10)),schedule:[{group:id(98),item,topic:0}]})
const packet=(receiver=0,trial=0)=>({scope,item,first,receiver,trial})

test('two slots are assigned before follow-ups and consume their exact schedule',()=>{
  const p=prepareQuotaReview(plan())
  assert.deepEqual(p.admitted[0],[true,false,false,false,false])
  for (const i of ids) for (const j of [0,1,2]) {
    const out=p.next(scope,packet(i,j))
    assert.deepEqual(out.V,[i,i])
    assert.deepEqual(out.A,i===0?[1,2]:[i,i])
    assert.ok(Object.isFrozen(out.A))
    for (const [x,y] of Object.values(out)) assert.ok(x!==y||x===i)
  }
  assert.throws(()=>p.next(scope,packet()))
})

test('the admission floor counts groups, not repeated prompts or rows',()=>{
  const data=plan()
  data.gate[0].group=data.gate[1].group
  const out=prepareQuotaReview(data).next(scope,packet())
  assert.deepEqual(out.N,[1,2])
  assert.deepEqual(out.A,out.V)
})

test('overlap, leaked labels, replay, unauthorised sources and detachment fail closed',()=>{
  for (const alter of [x=>x.origins.fill(id(2)),x=>x.gate[0].group=id(9),
    x=>x.schedule[0].group=id(10),x=>x.train[0].matrix[0][0].hit=true,x=>x.schedule[0].topic=1]) {
    const data=plan()
    alter(data)
    assert.throws(()=>prepareQuotaReview(data))
  }
  for (const packet0 of [packet(1),packet(0,1),{...packet(),first:{...first,hit:true}},
    {...packet(),scope:id(8)},{...packet(),second:first}]) {
    const p=prepareQuotaReview(plan())
    assert.throws(()=>p.next(scope,packet0))
    assert.throws(()=>p.next(scope,packet()))
  }
  const p=prepareQuotaReview(plan())
  assert.throws(()=>p.next(null,packet()))
  assert.throws(()=>p.next(scope,packet()))
  const q=prepareQuotaReview(plan())
  q.retire()
  assert.throws(()=>q.next(scope,packet()))
})
