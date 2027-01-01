import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {policies,sources} from './policy.mjs'
const load=k=>JSON.parse(readFileSync(new URL(k+'.json',import.meta.url)))
const deciders=policies(load('calibration'))
const replay=load('forest').map(({name,trees})=>sources.map(r=>deciders[r](name,trees[r])))
assert.deepEqual(replay,load('choices'))
console.log('Client reproduced every repair path and exposure count')
