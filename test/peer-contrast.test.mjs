import {test} from 'node:test'
import assert from 'node:assert/strict'
import {preparePeerContrast} from '../dist/client.js'
const digest = i=>'sha256:'+String(i).padStart(64,'0')
const scope = digest(8)
const peers = [0,0,1,1,1].map((choice,i)=>({
  origin:digest(i),choice,strong:true,
  margins:choice===0?[[100,-800],[-100,800]]:[[-100,-800],[100,800]],
}))
const calibration = [{peers,outcome:1},{peers,outcome:-1},{peers,outcome:1}]
const packet = {peers,scope,index:0}

test('calibrated replay selects existing proposals and tolerates all-wrong history',()=>{
  const run = preparePeerContrast(scope,calibration)
  const result = run.review(scope,packet)
  for (const choices of Object.values(result)) assert.deepEqual(choices,[1,1,1,1,1])
  const unanimous = peers.map(p=>({...p,choice:0,margins:[[10,-20]]}))
  const decision = run.review(scope,{peers:unanimous,index:1,scope})
  for (const choices of Object.values(decision)) assert.deepEqual(choices,[0,0,0,0,0])
  run.retire()
  assert.throws(()=>run.review(scope,{...packet,index:2}))
})

test('peer review rejects label leakage, invalid margins, unbound revisions and retries',()=>{
  for (const bad of [{outcome:1},{scope:digest(4)},{index:1},
    {peers:peers.map((p,i)=>i===0?{...p,origin:digest(9)}:p)},
    {peers:peers.map((p,i)=>i===0?{...p,margins:[[0,10],[20,50]]}:p)},
    {peers:peers.map((p,i)=>i===0?{...p,origin:digest(1)}:p)},
    {peers:peers.map(p=>({...p,gold:0}))}]) {
    const run = preparePeerContrast(scope,calibration)
    assert.throws(()=>run.review(scope,{...packet,...bad}))
    assert.throws(()=>run.review(scope,packet))
  }
  const run = preparePeerContrast(scope,calibration)
  assert.throws(()=>run.review(null,packet))
  assert.throws(()=>run.review(scope,packet))
  assert.throws(()=>preparePeerContrast(scope,[{peers,outcome:2}]))
})
