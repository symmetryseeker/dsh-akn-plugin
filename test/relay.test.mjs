import assert from 'node:assert/strict'
import test from 'node:test'
import {chooseHistoryPeer} from '../packages/client/src/window.ts'
test('peer choice uses only the requested completed periods and can abstain',()=>{
  const rows=[[0,4,-2,-1],[0,-1,1,-1],[0,-1,0,-1]]
  assert.equal(chooseHistoryPeer(0,4,rows,2),2)
  assert.equal(chooseHistoryPeer(0,4,rows,3),1)
  assert.equal(chooseHistoryPeer(3,4,[],2),0)
  assert.equal(chooseHistoryPeer(0,4,[],2,true),null)
  assert.equal(chooseHistoryPeer(0,4,rows,1,true),null)
  assert.equal(chooseHistoryPeer(1,4,[[1,0,1,0]],1),0)
  assert.throws(()=>chooseHistoryPeer(0,4,[[1,2,3,4]],2))
  assert.throws(()=>chooseHistoryPeer(0,4,[[0,1]],1))
  assert.throws(()=>chooseHistoryPeer(0,4,rows,0))
})
import {relayRounds,distinctRevisions,compareRelayPaths} from '../packages/client/src/relay.ts'
import {archive,entry,checkPacket,query,route,select,valid} from '../scripts/studies/flow/design.mjs'

const digest=i=>'sha256:'+String(i).repeat(64)
test('path choice requires a gain throughout the direct loss interval',()=>{
  const estimate={directUp:10,directDown:0,via:7,extraCost:0,lossLow:0.2,lossHigh:0.4}
  const pick=delta=>compareRelayPaths({...estimate,...delta}).recommendation
  assert.equal(pick({}),'shadow')
  assert.equal(pick({lossLow:0.4}),'relay')
  assert.equal(pick({lossLow:0.4,extraCost:2}),'direct')
  assert.equal(pick({directDown:10,via:10}),'shadow')
  assert.equal(pick({directDown:20,via:13}),'shadow')
  for(const v of [{lossLow:-1},{lossLow:0.5},{lossHigh:1.01},{extraCost:-1},{via:NaN}])
    assert.throws(()=>pick(v))
})
test('forwarded copies count once, withdrawals and equivocation suppress every route',()=>{
  const a={revisionKey:'p/21/r1',contentId:digest(1),via:'a'}
  const b={...a,via:'b'}
  const independent={...a,revisionKey:'p/22/r1'}
  const next={...a,revisionKey:'p/21/r2'}
  assert.deepEqual(distinctRevisions([a,b,independent],new Set()),[a,independent])
  assert.deepEqual(distinctRevisions([a,next,b],new Set([a.revisionKey])),[next])
  for(const rows of [[a,{...b,contentId:digest(2)},b],[{...a,contentId:digest(2)},b,a]])
    assert.deepEqual(distinctRevisions(rows,new Set()),[])
  assert.throws(()=>distinctRevisions([{...a,revisionKey:''}],new Set()))
})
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
