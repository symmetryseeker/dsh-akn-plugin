import {test} from 'node:test'
import assert from 'node:assert/strict'
import {assessClaimBoundary} from '../dist/client.js'
const id=i=>'sha256:'+String(i).padStart(64,'0')
const tag={scope:id(1),subject:id(2),revision:id(3)}
const note=(i,extra={})=>({...tag,evidence:id(i),origin:id(i+100),stance:'support',
  verified:true,withdrawn:false,parents:[],...extra})
const check=records=>assessClaimBoundary({...tag,records},()=>tag.scope)

test('a relay chain and repeated observations do not create independent support',()=>{
  const a=note(4),b=note(5,{parents:[id(4)]}),c=note(6,{parents:[id(5)]})
  assert.deepEqual(check([a,a,c,b]),{decision:'insufficient',sources:1,warnings:[],excluded:0,relays:2})
  assert.equal(check([a,note(9,{origin:a.origin})]).decision,'insufficient')
  assert.equal(check([a,note(9)]).decision,'eligible')
  assert.equal(check([note(4,{withdrawn:true}),b,c]).excluded,3)
})
test('uncertainty and challenges survive repeated support without being counted as refutations',()=>{
  for(const stance of ['challenge','uncertain']) {
    const r=note(8,{stance,verified:false})
    const result=check([note(4),note(5),r,note(7),r])
    assert.equal(result.decision,'verify')
    assert.deepEqual(result.warnings,[id(8)])
    assert.equal(result.sources,3)
    assert.equal(check([note(4),note(5),{...r,withdrawn:true}]).decision,'eligible')
  }
})
test('malformed provenance and revoked scopes cannot generate an eligible verdict',()=>{
  assert.throws(()=>check([note(4,{parents:[id(5)]})]))
  assert.throws(()=>check([note(4,{parents:[id(5)]}),note(5,{parents:[id(4)]})]))
  assert.throws(()=>check([note(4),note(4,{withdrawn:true})]))
  assert.throws(()=>check([note(4,{revision:id(9)})]))
  let n=0
  assert.throws(()=>assessClaimBoundary({...tag,records:[note(4),note(5)]},()=>n++?null:tag.scope))
})
