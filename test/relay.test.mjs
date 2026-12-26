import assert from 'node:assert/strict'
import test from 'node:test'
import {relayRounds} from '../packages/client/src/relay.ts'
import {archive,entry,checkPacket,query,route,select,valid} from '../scripts/studies/flow/design.mjs'

const digest=i=>'sha256:'+String(i).repeat(64)
const seeds=[0,1,2,3].map(owner=>({digest:digest(owner),owner}))
const packets=seeds.map(s=>({...s,tasks:[0,1,2,3].map(i=>s.owner+'-'+i),
  tip:Array.from({length:4},(_,i)=>'axis ticks plot '+(i===0?'?':'B')+' to A').join(' | ')}))

test('forwarding waits for the next tick, no shortcut or loop',()=>{
  const zero=relayRounds(4,1,0,seeds)
  assert.equal(zero.events.length,0)
  assert.deepEqual(zero.inboxes[1].map(x=>x.path),[[1]])
  const one=relayRounds(4,1,1,seeds)
  assert.equal(one.events.length,4)
  assert.deepEqual(one.inboxes[1].map(x=>x.path),[[1],[0,1]])
  const full=relayRounds(4,-1,3,seeds)
  assert.equal(full.events.length,12)
  for(const inbox of full.inboxes){
    assert.equal(new Set(inbox.map(x=>x.digest)).size,4)
    assert.ok(inbox.every(x=>new Set(x.path).size===x.path.length))
  }
  assert.deepEqual(full.inboxes[0].at(-1).path,[3,2,1,0])
})
test('a relay rejects invalid scopes and duplicate origins',()=>{
  for(const h of [-1,4,2.5])assert.throws(()=>relayRounds(4,1,h,seeds))
  assert.throws(()=>relayRounds(3,1,1,seeds))
  assert.throws(()=>relayRounds(4,2,1,seeds))
  assert.throws(()=>relayRounds(4,1,1,[...seeds,seeds[0]]))
  assert.throws(()=>relayRounds(4,1,1,[{owner:0,digest:'stale'}]))
})
test('the three-node graph never uses a fourth owner, same case inventory as archive',()=>{
  const p=packets.slice(0,3)
  const {cards}=route(p,3,1,2)
  const central=archive(p)
  for(const memory of cards){
    assert.deepEqual(memory.map(x=>x.task).sort(),central.map(x=>x.task).sort())
    assert.equal(memory.filter(x=>x.path.length===3).length,4)
    assert.ok(!memory.some(x=>x.path.includes(3)))
    assert.equal(select(memory,{id:'new',issue:'axis'},false).length,4)
  }
  assert.throws(()=>select([...central,central[0]],{id:'new',issue:'axis'}))
})
test('structured feedback includes wrong predictions, carrier identity and transfer path stay hidden',()=>{
  const x={id:'held',issue:'Axis labels',target:'B',cues:['label','plot','ticks','axis']}
  assert.equal(entry(x,'A4'),'axis label plot A to B')
  assert.equal(entry(x,''),'label plot ticks ? to B')
  assert.equal(valid('A.',false),false)
  assert.ok(!checkPacket('trust me'))
  const cards=archive(packets).slice(0,4)
  const spec={repo:'sample',choices:['pkg/left','pkg/right']}
  const a=query(spec,x,0,cards,false)
  const b=query(spec,{...x,target:'A'},0,cards.map(c=>({...c,path:[2,1,0]})),false)
  assert.deepEqual(a,b)
  assert.ok(!a.prompt.includes('sha256:'))
  assert.throws(()=>query(spec,x,0,cards.slice(0,3),false))
})
