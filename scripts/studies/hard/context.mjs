import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { prepare } from '../live/context.mjs'
import { task } from './cases.mjs'
import { empty, hash } from './protocol.mjs'

// Second query asks about a specific, complementary facet. No simulated check
// failure or permission override is used to get past private-first routing.
export const facets = {ledger:'结转校验',dispatch:'全局比较',trace:'迟到回包',
  reserve:'状态归并',archive:'迁移核对',releases:'构建追踪'}
export const buildHash = dist => hash(['aen','client','codex'].map(n=>readFileSync(join(dist,n+'.js'),'utf8')))
export async function retrieve(name,dist) {
  const item = task(name,1)
  const {B,C} = await prepare(item,dist,true)
  assert.ok(B.context && B.route==='local' && B.context===C.context)
  const extra = await prepare({...item,query:facets[name]},dist,true)
  assert.equal(extra.B.context,'')
  assert.equal(extra.C.route,'peer')
  const local = JSON.parse(B.context), peer = JSON.parse(extra.C.context)
  assert.equal(local.strategy,item.local.strategy)
  assert.equal(peer.strategy,item.peer.strategy)
  assert.ok(!local.safetyLabels.includes('one-hop-peer') && peer.safetyLabels.includes('one-hop-peer'))
  return {local,peer,localMs:B.lookupMs,peerMs:extra.C.lookupMs}
}

function render(cards,route) {
  const context = JSON.stringify(cards)
  // Per-template lookup, measured separately from individual calls.
  return {route,context,contextHash:hash(context),contextBytes:Buffer.byteLength(context),
    sections:cards.map(()=>['card','recipe']),lookupMs:0}
}
export function makeViews(types,materials) {
  const views = {}
  for (const type of types) {
    const parts = type.split('-').map(name=>materials[name])
    const own = parts.map(p=>p.local)
    views[type] = {A:empty,R:empty,B:render(own,'local'),C:render([...own,...parts.map(p=>p.peer)],'local+peer')}
  }
  return views
}
