import assert from 'node:assert/strict'
import {test} from 'node:test'
import {cutoff,decide,recommend} from './policy.mjs'

test('unavailable files, missing local observations and local matches cannot initiate a peer read',()=>{
  const no=()=>assert.fail('unexpected access')
  assert.equal(decide([-1,-1],no,[],no).checks,0)
  assert.equal(decide([2,4],()=>0,[1],no).checks,1)
  assert.equal(decide([2,4],()=>1,[],no).query,0)
  assert.equal(decide([2,4],()=>1,[4],no).query,0)
  assert.equal(decide([2,4],()=>1,[3],()=>[3]).swap,0)
  assert.equal(decide([2,4],()=>1,[3],()=>[4]).swap,1)
})

test('each history reveals only delivered successes and ties use the latest matching task',()=>{
  const row={size:10,edges:[[0,3],[1,4],[2,10]]}
  const history=[
    {size:8,accepted:[[9],[9],[],[]]},
    {size:14,accepted:[[],[8,7],[8],[7]]},
  ]
  // 3/15 == 4/20. The most similar third item has not arrived.
  const result=recommend(row,history)
  assert.deepEqual(result.shared,[1,7])
  assert.deepEqual(result.private,[[0,9],[1,7],[1,8],[1,7]])
  assert.deepEqual(recommend(row,[]).shared,[-1,-1])
  assert.deepEqual(['next','lag21','frozen'].map(s=>cutoff(150,s)),[149,129,99])
})
