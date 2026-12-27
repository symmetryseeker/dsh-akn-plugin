import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { extend } from './candidate.mjs'
import { rows,execute } from './execute.mjs'
import { selected,singles,combinations,extension,batch } from './cases.mjs'
import { config,hash } from './protocol.mjs'
import { buildHash,makeViews } from './context.mjs'

const [phase,folder,base='dist'] = process.argv.slice(2)
if (!['pilot','holdout'].includes(phase) || !folder) throw Error('Specify pilot or holdout and an output directory')
const read = name => JSON.parse(readFileSync(join(folder,name+'.json'),'utf8'))
const screened = rows(folder,'screen')
assert.equal(screened.length,singles.length*config.screenSize)
if (selected(screened).length<2) {
  const joint = rows(folder,'joint')
  assert.equal(joint.length,combinations.length*config.screenSize)
  screened.push(...joint)
}
if (!selected(screened).length) {
  const more = rows(folder,'extension')
  assert.equal(more.length,extension.length*config.screenSize)
  screened.push(...more)
}
const types = selected(screened)
assert.ok(types.length,'No eligible type')
const arms = ['A','R','B','C']
const views = makeViews(types,read('materials'))
const builds = [buildHash(base)]
if (phase==='holdout') {
  const pilot = read('pilot.lock')
  assert.deepEqual(pilot.types,types)
  assert.equal(pilot.views,hash(views))
  assert.deepEqual(pilot.builds,builds)
  assert.equal(rows(folder,'pilot').length,batch('pilot',types,arms).length*arms.length)
  const sdk = await import('../../../dist/client.js')
  extend(views,sdk.planReadOnlyInspection)
  arms.push('G','X','Y')
  builds.push(buildHash('dist'))
  assert.notEqual(builds[0],builds[1])
}
await execute({phase,folder,types,arms,views,builds})
