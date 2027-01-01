import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {fit} from './policy.mjs'

const read=k=>JSON.parse(readFileSync(new URL(k+'.json',import.meta.url)))
const rules=fit(read('cards'))
const replay=read('forest').map(h=>rules.map(rule=>rule(h)))
assert.deepEqual(replay,read('choices'))
console.log('The client reconstructed all mixed, private, fixed and first-stage recommendations')
