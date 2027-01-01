import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {library,router,pick} from './policy.mjs'

const read=k=>JSON.parse(readFileSync(new URL(k+'.json',import.meta.url)))
const discovery=read('discovery'),catalog=read('catalog'),cal=read('calibration')
for(const relay of [false,true]){
  const current=library(discovery,relay)
  assert.deepEqual(current,catalog)
  const choose=router(current,cal)
  for(const h of read('choices')){
    const {near,menus}=choose(h.features)
    assert.deepEqual(near,h.near)
    assert.deepEqual(menus,h.menus)
    assert.deepEqual(menus.map(g=>g.map(m=>pick(h.offers,m))),h.selected)
  }
}
console.log('Replayed original and twice-relayed catalogs with identical choices')
