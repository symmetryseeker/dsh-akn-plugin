import {test} from 'node:test'
import assert from 'node:assert/strict'
import {propose,transfer,evidenceOnly} from './policy.mjs'

test('no evidence, a tie and an inconsistent reviewer cannot force an unsupported replacement',()=>{
  const s=[[1,1,1,1],[1,2,2,2],[1,2,3,3],[1,2,2,4]]
  assert.equal(propose(s,0,1).switch,0)
  assert.equal(propose(s,0,2).switch,1)
  assert.equal(propose(s,0,4).other,3)
  assert.equal(propose(s,1).switch,0)
  s[2]=[0,0,0,0]
  assert.equal(propose(s,0).switch,0)
  assert.equal(propose(s,0,4,[3]).switch,1)
})

test('shared memory includes other model directions and excludes current, reverse and future feedback',()=>{
  const same=[[1,1,1,1],[1,2,2,2],[1,2,3,3],[1,2,4,4]]
  const reversed=[same[2],same[3],same[0],same[1]]
  const panel=Array.from({length:52},(_,i)=>i===49?reversed:same)
  const decisions=evidenceOnly(panel)
  const labels=Array.from({length:52},()=>[0,0,0,0])
  labels[49][3]=1
  labels[50][0]=1
  const history=transfer(decisions,labels,'next')
  assert.deepEqual(history[50][0],{personal:0,borrowed:2,current:1,private:0,shared:1})
  assert.equal(history[51][0].shared,0)
  assert.equal(transfer(decisions,labels,'lag21')[50][0].shared,0)
  assert.equal(transfer(decisions,labels,'frozen')[51][0].shared,1)
  assert.throws(()=>transfer(decisions,labels,'other'))
})
