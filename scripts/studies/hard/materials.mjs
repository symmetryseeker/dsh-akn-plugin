import { join } from 'node:path'
import { existsSync, writeFileSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { retrieve } from './context.mjs'
import { extension } from './cases.mjs'

const [folder,dist='dist'] = process.argv.slice(2)
const path = join(folder,'materials.json')
const previous = existsSync(path) && JSON.parse(readFileSync(path,'utf8'))
const materials = {}
for (const name of extension) {
  const m = materials[name] = await retrieve(name,dist)
  if (previous) for (const source of ['local','peer']) assert.deepEqual(m[source],previous[name][source])
  console.log(name,'private + peer',m.localMs,m.peerMs)
}
if (!previous) writeFileSync(path,JSON.stringify(materials,null,2)+'\n',{flag:'wx'})
