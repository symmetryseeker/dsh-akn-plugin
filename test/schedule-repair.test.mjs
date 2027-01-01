import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prepareScheduleAudit,prepareRepairMemory} from '../dist/client.js'

const shop={routes:[[0,1],[1,0]],times:[[3,2],[4,1]]}
const offer=s=>({scope:s.scope,source:0,attempt:0,order:[[0,1],[0,1]]})

test('a remote suggestion must be regenerated locally and the original plan remains valid',()=>{
  const s=prepareScheduleAudit(shop), raw=offer(s)
  const initial=s.beginRepair(raw)
  assert.equal(initial.makespan,10)
  const move=initial.options[0]
  assert.deepEqual([move.machine,move.position,move.first,move.second],[1,0,0,1])
  assert.equal(move.gain,4)
  raw.order[1].reverse()
  initial.order()[1].reverse()
  const next=initial.apply(move)
  assert.equal(next.makespan,6)
  assert.deepEqual(next.order(),[[0,1],[1,0]])
  assert.deepEqual(initial.order(),offer(s).order)
  assert.throws(()=>initial.apply({...move}))
  assert.throws(()=>initial.apply(s.beginRepair(offer(s)).options[0]))
  assert.throws(()=>next.apply(move))
  assert.throws(()=>move.features.reverse())
  assert.throws(()=>s.beginRepair({...offer(s),order:[[1,0],[0,1]]}))
  assert.throws(()=>s.beginRepair({...offer(s),scope:'another'}))
})

test('zero time, singleton paths and immediate undo do not create extra branches',()=>{
  for(const times of [[[0],[0],[0]],[[4],[2],[5]]]){
    const s=prepareScheduleAudit({routes:[[0],[0],[0]],times})
    const root=s.beginRepair({...offer(s),order:[[0,1,2]]})
    if(!root.makespan) assert.equal(root.options.length,0)
    else {
      assert.deepEqual(root.options.map(v=>v.position),[0,1])
      assert.deepEqual(root.apply(root.options[0]).options.map(v=>v.position),[1])
    }
  }
})

const target=()=>({scope:'v1',task:'new',step:1,features:Array(12).fill(0)})
const record=i=>({...target(),source:i%4,rank:i,task:'t'+i,actual:[100,99,98]})
test('paired adverse evidence, matching, silence and frozen provenance',()=>{
  const rows=Array.from({length:13},(_,i)=>record(i))
  rows[12].actual=[100,10,50]
  const p=prepareRepairMemory('v1',rows.reverse())
  rows[0].actual.fill(1)
  const a=p.suggest(target(),'matched')
  assert.equal(a.option,1)
  assert.equal(a.evidence.length,12)
  assert.equal(a.evidence[0].reward,10000)
  assert.throws(()=>a.evidence.reverse())
  assert.equal(p.suggest(target(),'fixed').option,0)
  assert.deepEqual(p.suggest({...target(),step:0},'matched'),{option:0,evidence:[]})
  assert.equal(prepareRepairMemory('v1',[]).suggest(target(),'matched').option,0)
})

test('reject duplicated observations, replay, unverified fields and scope drift',()=>{
  const h=record(0), p=prepareRepairMemory('v1',[h])
  assert.throws(()=>prepareRepairMemory('v1',[h,{...h,source:2}]))
  assert.throws(()=>prepareRepairMemory('v1',[h,{...record(1),rank:0}]))
  assert.throws(()=>prepareRepairMemory('v1',[{...h,scope:'v2'}]))
  assert.throws(()=>p.suggest({...target(),task:h.task},'fixed'))
  assert.throws(()=>p.suggest({...target(),actual:h.actual},'matched'))
  assert.throws(()=>p.suggest({...target(),scope:'v2'},'matched'))
})
