import assert from 'node:assert/strict'
import test from 'node:test'
import { disputedReplicaKeys, filterUniqueAssignments, planDemand, resolveMissingFact, supportsLookup } from '../packages/client/src/demand.ts'
import { route, protocols } from '../scripts/studies/demand/simulate.mjs'
import { readFileSync } from 'node:fs'

const own = { scope:'s', task:'i', peer:'a', subject:'B' }
const b = {...own,peer:'b'}
const c = {...own,peer:'c'}
test('remote admission counts distinct matching peers on this specific task only', () => {
  assert.ok(supportsLookup(own,[b,c],2))
  for (const x of [b, own, {...c,scope:'other'}, {...c,task:'other'}, {...c,subject:'A'}]) {
    assert.equal(supportsLookup(own,[b,x],2),false)
  }
  assert.equal(supportsLookup(own,[b,c,{...c,subject:'C'}],2),false)
  assert.equal(supportsLookup({...own, subject:''},[b,c],0),false)
  assert.throws(() => supportsLookup(own,[b],-1))
})
test('verified copies sharing a lineage or evidence cannot create a quorum', () => {
  const x = {...b,evidence:'1',upstream:'p',verified:true,withdrawn:false,value:'R'}
  const y = {...x,peer:'c',evidence:'2',upstream:'q'}
  const decide = (...xs) => resolveMissingFact('s','B',xs).decision
  assert.equal(decide(x,y),'use')
  for (const patch of [{peer:'b'},{upstream:'p'},{upstream:''},{value:'Q'},{evidence:'1'},
    {scope:'v2'},{verified:false},{withdrawn:true},{subject:'C'}]) {
    assert.equal(decide(x,{...y,...patch}),'defer')
  }
  assert.equal(decide(x,y,{...y,withdrawn:true},y),'defer')
  assert.equal(decide(x,y,{...y,evidence:'3',value:'Q'}),'defer')
})
test('batch queries deduplicate misses and never expand the authorized peer list', () => {
  const local = new Set(['A'])
  const keys = ['A','B','C','C','']
  const catalog = new Map([['p',['C']],['q',['A']],['outside',['B']]])
  assert.deepEqual(planDemand(local,keys,['p','p','q'],catalog),[{peer:'p',subjects:['C']}])
  assert.deepEqual(planDemand(local,keys,['p']),[{peer:'p',subjects:['B','C']}])
  assert.deepEqual(planDemand(local,['A'],['p']),[])
})
test('one-to-one constraint protects resident records and rejects both sides of a collision', () => {
  const local = new Map([['A','1'],['D','4']])
  const apply = xs => [...filterUniqueAssignments(local,new Map(xs))]
  assert.deepEqual(apply([['B','1'],['C','3'],['A','2']]),[['C','3']])
  assert.deepEqual(apply([['B','2'],['C','2']]),[])
  // A valid-looking swap cannot be detected without another authority.
  assert.deepEqual(apply([['B','3'],['C','2']]),[['B','3'],['C','2']])
})
test('co-holders can object to a missing or changed copy but cannot assign replacement values', () => {
  const resident = new Map([['A','1'],['B','2'],['C','3']])
  const claims = new Map([['A','1'],['B','4'],['D','2']])
  assert.deepEqual(disputedReplicaKeys(resident,['A','B','B','C'],claims),['B','C'])
  assert.equal(resident.get('B'),'2')
  assert.deepEqual(disputedReplicaKeys(resident,[],claims),[])
})
test('routing cannot see answer keys and cached rules never bypass the admission decision', () => {
  const panel = JSON.parse(readFileSync(new URL('../scripts/studies/demand/panel.json',import.meta.url)))
  const p = protocols.find(p => p.name === 'unique3')
  const t = panel[0]
  const tickets = [
    {item:'1',target:'B',answers:['B','B','B','C']},
    {item:'2',target:'B',answers:['B','A','A','A']},
  ]
  const a = route({...t,tickets},p,{type:'clean'})
  const blind = tickets.map(({item,answers}) => ({item,answers}))
  assert.deepEqual(a,route({...t,tickets:blind},p,{type:'clean'}))
  assert.ok(a.decisions[0].action)
  assert.equal(a.decisions[1].action,null)
})
