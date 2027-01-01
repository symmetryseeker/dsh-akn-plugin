import {test} from 'node:test'
import assert from 'node:assert/strict'
import {preparePriorityLibrary,priorityCardDigest as id,priorityCoefficients} from '../dist/client.js'

const tag=i=>'sha256:'+i.toString(16).padStart(64,'0')
const scope=tag(99)
function fixture(){
  const records=Array.from({length:24},(_,i)=>({
    kind:'discovery',scope,source:Math.floor(i/6),rank:i%6,rule:i+1,evidence:tag(100+i),
  }))
  const copy={kind:'relay',scope,source:2,parent:id(records[6])}
  const echo={kind:'relay',scope,source:3,parent:id(copy)}
  records.push(copy,echo)
  const access={scope,receiver:0,listed:new Set(records.map(id)),
    readable:new Set([...records.map(id),...records.slice(0,24).map(h=>h.evidence)]),withdrawn:new Set()}
  return {records,copy,echo,access,open:()=>preparePriorityLibrary(records,scope,0,()=>access)}
}
const rules=view=>view.mixed.map(c=>c.rule)

test('allowlisted coefficients are immutable and never interpreted as code',()=>{
  const table=Array.from({length:323},(_,i)=>priorityCoefficients(i+1))
  assert.equal(new Set(table.map(x=>x.join(','))).size,323)
  assert.deepEqual(table[0],[-1,-4,-8,-2,-4])
  for(const bad of [0,324,-1,1.5,'1',{}]) assert.throws(()=>priorityCoefficients(bad))
  assert.throws(()=>table[0].reverse())
  assert.throws(()=>id({...fixture().records[0],expression:'unexpected'}))
})

test('echoes resolve to the original discovery, then a withdrawn parent or evidence invalidates the chain',()=>{
  const {records,copy,access,open}=fixture(), lib=open()
  const root=id(records[6])
  assert.deepEqual(rules(lib.snapshot()),[1,2,3,7,13,19])
  access.listed.delete(root)
  access.listed.delete(id(copy))
  assert.equal(lib.snapshot().mixed[3].origin,root)
  records[6].rule=50
  assert.equal(lib.reopen(root),priorityCoefficients(7))
  access.withdrawn.add(id(copy))
  assert.equal(lib.reopen(root),null)
  assert.deepEqual(rules(lib.snapshot()),[1,2,3,8,13,19])
  access.withdrawn.clear()
  access.readable.delete(records[6].evidence)
  assert.equal(lib.reopen(root),null)
  access.readable.add(records[6].evidence)
  access.withdrawn.add(root)
  assert.equal(lib.reopen(root),null)
})

test('duplicate recipes cannot increase capacity and denied peers leave a private window',()=>{
  const {records,access,open}=fixture()
  access.listed=new Set(records.slice(0,24).map(id))
  records[6].rule=4
  access.listed.add(id(records[6]))
  access.readable.add(id(records[6]))
  const lib=open()
  assert.deepEqual(rules(lib.snapshot()),[1,2,3,8,13,19])
  access.listed=new Set(records.slice(0,6).map(id))
  assert.deepEqual(rules(lib.snapshot()),[1,2,3,4,5,6])
  access.withdrawn.add(id(records[0]))
  assert.equal(lib.snapshot(),null)
})

test('scope and principal changes fail closed and competing revisions cannot silently win',()=>{
  const {records,access,open}=fixture()
  const lib=open()
  access.receiver=1
  assert.equal(lib.snapshot(),null)
  access.receiver=0
  access.scope=tag(101)
  assert.equal(lib.snapshot(),null)
  access.scope=scope
  const other={...records[0],rule:300}
  access.readable.add(id(other))
  access.listed.add(id(other))
  records.push(other)
  assert.equal(open().snapshot(),null)
  assert.equal(preparePriorityLibrary([],scope,0,()=>null).snapshot(),null)
})
