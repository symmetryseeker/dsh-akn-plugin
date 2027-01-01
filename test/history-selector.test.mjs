import {test} from 'node:test'
import assert from 'node:assert/strict'
import {boundedCorrectionDigest,historyQueryDigest,prepareHistorySelector} from '../dist/client.js'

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
  const request={scope,receiver:0,frequency:0,length:40,features:[...vector],totals:[800_000,600_000,0,2,4],headers:items}
  const reads=[]
  const read=id=>{reads.push(id);return data.get(id)}
  return {items,data,grant,request,reads,read}
}


const leaf=(route,id=0)=>({id,route,original:route})
const tree={column:2,threshold:1,left:leaf('P'),right:{column:11,threshold:0,left:leaf('D',1),right:leaf('H',2)}}
function use(s,rule=tree){
  const engine=prepareHistorySelector({revision:scope,tree:rule})
  Object.assign(s.grant,{queryDigest:historyQueryDigest(s.request),policyDigest:engine.policyDigest,generation:6})
  return (read=s.read)=>engine.choose(s.request,()=>s.grant,read)
}

test('header-only routing precedes payload reads, duplicated headers do not add votes',()=>{
  const s=fixture()
  s.request.headers=[...s.items,...s.items].reverse()
  const r=use(s)()
  assert.equal(r.route,'D')
  assert.equal(r.peerReads,4)
  assert.deepEqual(r.slots,[4,5,6,7])
  assert.deepEqual(s.reads,r.receipts)
  const other=fixture(-500_000)
  const t=use(other)()
  assert.equal(t.route,r.route)
  assert.deepEqual(t.slots,r.slots)
  assert.notEqual(t.proposal,r.proposal)
})

test('a private calibration veto opens only self records even with peer access',()=>{
  const s=fixture()
  const r=use(s,{id:0,original:'D',route:'P'})()
  assert.equal(r.peerReads,0)
  assert.equal(r.original,'D')
  assert.deepEqual(s.reads,s.items.slice(0,4).map(e=>e.id))
  assert.throws(()=>use(s,{id:0,original:'D',route:'H'}))
  const boundary=fixture()
  boundary.request.totals[0]=400_000
  assert.equal(use(boundary)().route,'P')
})

test('checking current seals, feature inputs and header consistency before the first read',()=>{
  for(const change of [s=>s.grant.queryDigest=scope,s=>s.grant.policyDigest=scope,
    s=>s.request.features[0]=42,s=>s.request.totals[1]=6,s=>s.grant.receiver=1,
    s=>s.grant.withdrawn.add(s.items[31].id)]){
    const s=fixture(), run=use(s)
    change(s)
    assert.equal(run(),null)
    assert.equal(s.reads.length,0)
  }
  const f=fixture()
  f.request.headers.push({...f.items[2],anchor:3})
  assert.equal(use(f)(),null)
  assert.equal(f.reads.length,0)
})

test('a partial read never restarts on another branch',()=>{
  for(const i of [1,2,3,4]){
    const s=fixture(),run=use(s)
    assert.equal(run(id=>{
      const r=s.read(id)
      if(s.reads.length===i)s.grant.generation++
      return r
    }),null)
    assert.equal(s.reads.length,i)
  }
})
