import {test} from 'node:test'
import assert from 'node:assert/strict'
import {portfolioOptions as options, preparePortfolioAllocation as prepare} from '../dist/client.js'

const task=()=>({name:'target',scope:'revision-1',features:Array(7).fill(0)})
const data=()=>Array.from({length:40},(_,i)=>({
  ...task(),name:String(i).padStart(2,'0'),features:[0,0,0,0,0,0,i<24?1:0],
  loss:[0,1,2,3].map(r=>options(r).map(s=>Number(s!==(i<24?'0123':String(r).repeat(4))))),
}))

test('every receiver has 20 legal allocations, including silence and full diversity',()=>{
  for(let r=0;r<4;r++){
    const list=options(r)
    assert.equal(new Set(list).size,20)
    assert.equal(list[0],'0123')
    assert.equal(list[1],String(r).repeat(4))
    assert.ok(list.every(s=>s.includes(String(r)) && /^[0-3]{4}$/.test(s) && [...s].sort().join('')===s))
    assert.throws(()=>list.reverse())
  }
  assert.throws(()=>options(4))
})

test('a matched cohort can prefer no peers even when the aggregate favors sharing',()=>{
  const rows=data(), policy=prepare(rows.reverse())
  rows[0].features.fill(1000)
  assert.deepEqual(policy.fixed,Array(4).fill('0123'))
  assert.deepEqual(policy.allocate(task(),'size').allocation,policy.fixed)
  const answer=policy.allocate(task(),'context')
  assert.deepEqual(answer.allocation,['0000','1111','2222','3333'])
  assert.equal(answer.neighbors[0],'24')
  assert.throws(()=>answer.allocation.reverse())
  assert.deepEqual(answer,prepare(data()).allocate(task(),'context'))
})

test('fixed prior stabilizes small local differences and ties prefer 0123',()=>{
  const rows=data()
  for(const h of rows) for(const costs of h.loss) costs.fill(0)
  const tie=prepare(rows)
  assert.deepEqual(tie.allocate(task(),'context').allocation,Array(4).fill('0123'))
  rows[39].loss[0][0]=1
  rows[0].loss[0].fill(20,1)
  assert.equal(prepare(rows).allocate(task(),'context').allocation[0],'0123')
})

test('reject partial, duplicate, mixed or replayed observations and outcome-bearing targets',()=>{
  const rows=data(), p=prepare(rows)
  assert.throws(()=>prepare(rows.slice(0,15)))
  assert.throws(()=>prepare([...rows,rows[0]]))
  assert.throws(()=>p.allocate({...task(),name:'01'},'context'))
  assert.throws(()=>p.allocate({...task(),scope:'different'},'size'))
  assert.throws(()=>p.allocate({...task(),loss:[]},'size'))
  assert.throws(()=>p.allocate(task(),'wrong'))
  rows[2].scope='rev2'
  assert.throws(()=>prepare(rows))
  rows[2].scope=task().scope
  rows[0].loss[0].pop()
  assert.throws(()=>prepare(rows))
})
