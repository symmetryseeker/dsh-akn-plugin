import assert from 'node:assert/strict'
import { test } from 'node:test'
import { prepareReproposals as plan } from '../dist/client.js'

const batch = () => ({
  sources:[0,1], budget:2, pooled:{model:1,vote:0},
  contexts:[{context:1,weights:{model:1,vote:1}},{context:2,weights:{model:1,vote:0}}],
  rows:[[600000,300000,100000],[420000,410000,170000],[410000,420000,170000]]
    .map((v,i)=>({item:10-i,context:i===2?2:1,reports:[v,[...v]]})),
})
const read = item=>({item,counts:[0,1,5]})

test('freeze ranking before reads, reopen the third class and retain a contextual veto',()=>{
  const input=batch(), p=plan(input), calls=[]
  assert.deepEqual(p.requests,[9,8])
  input.contexts[0].weights.vote=0
  input.rows.reverse()
  assert.throws(()=>p.requests.reverse())
  const [silent,allow,veto]=p.resolve(i=>{ calls.push(i); return read(i) })
  assert.deepEqual(calls,[9,8])
  assert.equal(silent.votes,0)
  assert.equal(silent.current,silent.reopened)
  assert.deepEqual(allow,{item:9,context:1,votes:6,current:0,limited:1,majority:2,
    fixed:2,pooled:0,plurality:2,reopened:2})
  assert.equal(veto.reopened,1)
  assert.equal(veto.fixed,2)
  assert.throws(()=>p.resolve(read),/Closed/)
})

test('plurality is distinct from strict majority, with ties decided by pool then class',()=>{
  const x=batch()
  x.rows[1].reports=[[400000,400000,200000],[400000,400000,200000]]
  const [,a,b]=plan(x).resolve(item=>({item,counts:item===9?[1,2,3]:[3,3,0]}))
  assert.equal(a.current,0)
  assert.equal(a.plurality,2)
  assert.equal(a.majority,0)
  assert.equal(b.plurality,1)
  const silent=plan({...x,budget:0}).resolve(()=>assert.fail())
  assert.ok(silent.every(r=>r.votes===0))
})

test('reject scope, schema, roster and label violations',()=>{
  for(const change of [
    x=>x.sources.fill(1), x=>x.contexts.push(x.contexts[0]), x=>x.rows[0].item=8,
    x=>x.rows[0].context=3, x=>x.rows[0].target=0, x=>x.rows[0].reports.pop(),
    x=>x.rows[0].reports[0]=[1e6,0], x=>x.rows[0].reports[0][0]+=2, x=>x.pooled.vote=-1,
  ]){
    const x=batch()
    change(x)
    assert.throws(()=>plan(x))
  }
})
test('a failed panel cannot be retried or rebound under the same plan',()=>{
  for(const reply of [()=>read(8),i=>({item:i,counts:[0,0,0]}),i=>({item:i,counts:[1,2]})]){
    const p=plan(batch())
    assert.throws(()=>p.resolve(reply))
    assert.throws(()=>p.resolve(read),/Closed/)
  }
})
