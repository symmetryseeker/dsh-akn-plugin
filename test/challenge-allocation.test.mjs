import assert from 'node:assert/strict'
import { test } from 'node:test'
import { allocateChallenges as allocate } from '../dist/client.js'

const v = x => [x, 1000000-x, 0]
const row = (item,confidence,peer) => ({
  item, local:v(confidence), peers:[v(peer),v(peer),v(peer)]
})
const batch = {sources:[1,2,3,4],rank:'peer',budget:1,rows:[
  row(7,510000,480000),row(2,610000,10000),row(1,610000,10000),row(9,500000,500000),
]}

test('both schedules freeze before the first observation and ties follow position',()=>{
  const p = allocate(batch)
  assert.deepEqual(p.requests,[2])
  assert.deepEqual(allocate({...batch,rank:'private'}).requests,[7])
  assert.deepEqual(allocate({...batch,budget:9}).requests,[2,1,7])
  assert.deepEqual(allocate({...batch,budget:0}).resolve(()=>assert.fail()),[0,0,0,0])
  assert.throws(()=>p.requests.push(1))
  assert.throws(()=>{p.decisions[1].current=1})
  const calls=[]
  assert.deepEqual(p.resolve(item=>{calls.push(item);return {item,counts:[0,3,1]}}),[0,1,0,0])
  assert.deepEqual(calls,[2])
  assert.throws(()=>p.resolve(()=>assert.fail()),/Closed/)
})

test('a third majority holds, no majority retains, invalid or substituted evidence closes',()=>{
  for(const [counts,want] of [[[1,1,2],0],[[1,0,3],null],[[3,0,1],0],[[0,3,0],1]]) {
    assert.equal(allocate(batch).resolve(item=>({item,counts}))[1],want)
  }
  for(const patch of [{item:1},{counts:[1,0]},{counts:[0,0,0]},{grade:1}]) {
    const p=allocate(batch)
    assert.throws(()=>p.resolve(item=>({item,counts:[1,2,1],...patch})))
    assert.throws(()=>p.resolve(()=>assert.fail()),/Closed/)
  }
  for(const patch of [{sources:[1,1,2,3]},{rows:[batch.rows[0],batch.rows[0]]},
    {budget:-1},{label:0},{rows:[{...batch.rows[0],local:[1,0,0]}]}]) {
    assert.throws(()=>allocate({...batch,...patch}))
  }
})
