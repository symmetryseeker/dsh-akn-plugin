import {test} from 'node:test'
import assert from 'node:assert/strict'
import {boundedCorrectionDigest,prepareBoundedCorrection,projectForecastCorrection} from '../dist/client.js'

const scope='sha256:'+'a'.repeat(64)
const vector=[0,0,0,0,0,0]

function fixture(amount=200_000){
  const data=new Map()
  const items=Array.from({length:32},(_,i)=>{
    const source=i>>2, anchor=source===1?2:0
    const info={scope,source,cut:i%4,anchor,features:[i,...vector.slice(1)]}
    const gains=[0,amount,0,amount,-5_000_000]
    const id=boundedCorrectionDigest(info,gains)
    data.set(id,gains)
    return {...info,id}
  })
  const listed=new Set(data.keys())
  const grant={scope,receiver:0,listed,readable:listed,withdrawn:new Set()}
  const request={scope,receiver:0,anchor:2,features:vector,mode:'matched'}
  const reads=[]
  const read=id=>{reads.push(id);return data.get(id)}
  return {items,data,grant,request,reads,read}
}

test('projection is coordinatewise maximal toward the proposal, including sign and zero',()=>{
  const a=[],q=[]
  for(let b=-12;b<=12;b++)for(let x=-13;x<=13;x++){a.push(b);q.push(x)}
  for(let k=0;k<a.length;k+=48){
    const base=a.slice(k,k+48).map(String),next=q.slice(k,k+48).map(String)
    const result=projectForecastCorrection([base,next,next,next,next],0,1)
    const abs=x=>x<0n?-x:x
    for(const [j,value] of result.numerators.entries()){
      const b=BigInt(base[j])*1599n,x=BigInt(next[j])*1599n,y=BigInt(value)
      const legal=v=>40n*abs(b-v)<=abs(b)+abs(v)
      assert.ok(legal(y))
      assert.ok(b<=x ? b<=y && y<=x : x<=y && y<=b)
      if(x!==y)assert.ok(!legal(y+(x>y?1n:-1n)))
    }
    assert.throws(()=>result.numerators.reverse())
  }
})
test('64-digit values, small changes, exact boundaries and schema rejection',()=>{
  const large='9'.repeat(64)
  const rows=[['39','41','0',large],['41','39','-1',large]]
  const all=[...rows,rows[0],rows[1],rows[0]]
  const result=projectForecastCorrection(all,0,1)
  assert.deepEqual(result.numerators,['65559','62361','0',String(BigInt(large)*1599n)])
  assert.equal(result.clamped,1)
  assert.equal(result.changed,2)
  for(const bad of ['1.5','-0','9'.repeat(65),'1e5'])
    assert.throws(()=>projectForecastCorrection(all.map(()=>[bad]),0,1))
  assert.throws(()=>projectForecastCorrection([['0'],...all.slice(1)],0,1))
  assert.throws(()=>projectForecastCorrection(all,0,5))
})

test('metadata-only matching can choose four peers or none and opens exactly four receipts',()=>{
  const {items,grant,request,reads,read}=fixture()
  const select=prepareBoundedCorrection([...items,...items].reverse())
  for(const [mode,slots] of [['matched',[4,5,6,7]],['nearest',[0,1,2,3]],['private',[0,1,2,3]],['fixed',[0,4,8,12]]]){
    const decision=select({...request,mode},()=>grant,read)
    assert.equal(decision.proposal,1)
    assert.deepEqual(decision.slots,slots)
    assert.deepEqual(reads.splice(0),decision.receipts)
  }
  assert.deepEqual(select({...request,anchor:0},()=>grant,read).slots,[0,1,2,3])
})
test('strict margin retains the private anchor and impossible reports are refused',()=>{
  const {items,grant,request,data,read}=fixture(100_000)
  const select=prepareBoundedCorrection(items)
  const decision=select(request,()=>grant,read)
  assert.equal(decision.proposal,2)
  assert.equal(decision.aboveMargin,false)
  data.get(items[4].id)[2]=1
  assert.equal(select(request,()=>grant,read),null)
  const {id,...info}=items[4]
  assert.throws(()=>boundedCorrectionDigest(info,[0,0,0,0,5_000_001]))
  assert.throws(()=>boundedCorrectionDigest(info,[0,0,1,0,0]))
  assert.throws(()=>prepareBoundedCorrection([{...items[4],payload:'untrusted'}]))
})
test('mismatched scope, missing reads, stale gains, conflicts and withdrawal fail closed',()=>{
  const {items,grant,request,read,reads}=fixture()
  const select=prepareBoundedCorrection(items)
  assert.equal(select(request,()=>null,read),null)
  assert.equal(select(request,()=>({...grant,receiver:2}),read),null)
  assert.equal(select({...request,scope:'sha256:'+'0'.repeat(64)},()=>grant,read),null)
  const broken=prepareBoundedCorrection([...items,{...items[0],id:items[1].id}])
  assert.equal(broken(request,()=>grant,read),null)
  assert.equal(reads.length,0)
  assert.equal(select(request,()=>grant,()=>[0,0,0,0,0]),null)
  assert.equal(select(request,()=>grant,id=>{
    grant.withdrawn.add(items[5].id)
    return read(id)
  }),null)
  assert.equal(reads.length,1)
  assert.equal(select({...request,mode:'private'},()=>grant,id=>{
    grant.withdrawn.add(items[0].id)
    return read(id)
  }),null)
})
