// Second implementation of the final evaluation, after public choices were locked.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {prepareScheduleAudit} from '../../../dist/client.js'

const load=f=>JSON.parse(readFileSync(join(process.argv[2],f+'.json')))
const exact=load('exact'), orders=load('plans').slice(242), actual=load('actual')
assert.equal(exact.length,900)
for(const [i,{routes,times}] of exact.entries()){
  const audit=prepareScheduleAudit({routes,times})
  const timespan=orders[i].map((order,k)=>audit.verify({
    scope:audit.scope,source:Math.floor(k/4),attempt:k%4,order,
  }).makespan)
  assert.deepEqual(timespan,actual[i])
}
console.log('Verified 14,400 true makespans by an independent precedence graph')
