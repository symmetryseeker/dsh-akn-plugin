// Check the client against the public frozen evidence, including tie handling.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fit} from './policy.mjs'

const read=f=>JSON.parse(readFileSync(new URL(f+'.json',import.meta.url)))
const {leader,fixed,decide}=fit(read('calibration'))
const lock=read('lock')
assert.deepEqual(fixed,lock.fixed)
assert.equal(leader,lock.leader)
for(const {scope,name,features,context,size} of read('choices'))
  assert.deepEqual(decide({scope,name,features}),{context,size})
console.log('Verified fixed, size-only and context allocations')
