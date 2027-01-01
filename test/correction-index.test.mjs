import test from 'node:test'
import assert from 'node:assert/strict'
import {prepareCorrectionIndex,correctionDigest} from '../dist/client.js'

const scope='sha256:'+'1'.repeat(64)
const features=[0,0,0,0,0,0]
function scenario(first=100_001){
  const values=new Map()
  const entries=Array.from({length:32},(_,i)=>{
    const e={scope,source:i>>2,cut:i%4,features:[i,...features.slice(1)]}
    const gain=[first,first,-5,0], id=correctionDigest(e,gain)
    values.set(id,gain)
    return {...e,id}
  })
  const listed=new Set(values.keys())
  const grants={scope,receiver:0,listed,readable:listed,withdrawn:new Set()}
  const query={scope,receiver:0,features,mode:'diverse'}
  const seen=[]
  function read(id){seen.push(id); return values.get(id)}
  return {entries,values,grants,query,seen,read}
}
test('pairing ranks metadata before any gain reads and caps access at four',()=>{
  const {entries,query,seen,read,grants}=scenario()
  const route=prepareCorrectionIndex([...entries,...entries].reverse())
  for(const mode of ['diverse','private','nearest','fixed']){
    const result=route({...query,mode},()=>grants,read)
    assert.equal(result.action,1)
    assert.deepEqual(result.slots,['diverse','fixed'].includes(mode)?[0,4,8,12]:[0,1,2,3])
    assert.deepEqual(seen.splice(0),result.receipts)
    assert.throws(()=>result.slots.reverse())
  }
})
test('strict margin, scoped queries and evidence integrity',()=>{
  const {entries,query,read,grants}=scenario(100_000)
  const route=prepareCorrectionIndex(entries)
  assert.equal(route(query,()=>grants,read).action,0)
  assert.equal(route(query,()=>({...grants,receiver:2}),read),null)
  assert.equal(route(query,()=>null,read),null)
  assert.equal(route(query,()=>grants,()=>[0,200_000,0,0]),null)
  assert.throws(()=>route({...query,features:[0,0,0,0,0,NaN]},()=>grants,read))
  assert.throws(()=>prepareCorrectionIndex([{...entries[0],dynamicCode:'x'}]))
})
test('withdrawal before and during a read suppresses access or the final decision',()=>{
  const {entries,query,grants,read,seen}=scenario()
  const route=prepareCorrectionIndex(entries)
  grants.withdrawn.add(entries[0].id)
  assert.deepEqual(route(query,()=>grants,read).slots,[1,4,8,12])
  assert.ok(!seen.includes(entries[0].id))
  for(const item of entries.slice(12)) grants.withdrawn.add(item.id)
  assert.equal(route(query,()=>grants,read),null)
  grants.withdrawn.clear()
  assert.equal(route(query,()=>grants,id=>{
    grants.withdrawn.add(entries[0].id)
    return read(id)
  }),null)
})
test('conflicting versions fail closed, hidden entries cannot displace visible ones',()=>{
  const {entries,query,read,grants}=scenario()
  const bad={...entries[1],cut:0,id:'sha256:'+'b'.repeat(64)}
  const run=prepareCorrectionIndex([...entries,bad])
  assert.equal(run(query,()=>grants,read).action,1)
  grants.listed.add(bad.id)
  assert.equal(run(query,()=>grants,read),null)
})
