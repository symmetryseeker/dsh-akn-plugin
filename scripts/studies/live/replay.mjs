// Rebuild what the host passed to the agent. Local MCP and loopback only, no model.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { prepare } from './context.mjs'
import { hash, prompt } from './protocol.mjs'
import { score } from './score.mjs'
import { cases as data } from './data.mjs'
import { cases as ops } from './ops.mjs'
import { cases as code } from './code.mjs'

const folder = process.argv[2] ?? fileURLToPath(new URL('./results/', import.meta.url))
const original = resolve(process.argv[3] ?? 'dist')
const tasks = [...data, ...ops, ...code]
const queue = []
for (const split of ['discovery','holdout']) {
  score(folder, split)
  const rows = readFileSync(join(folder, split+'.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s))
  for (const item of tasks.filter(t=>t.split===split)) {
    queue.push({item, block:rows.filter(r=>r.id===item.id)})
  }
}

let verified = 0
async function worker() {
  while (queue.length) {
    const {item,block} = queue.shift()
    const raw = await prepare(item, original)
    const views = {A: {context:'',route:'none',sections:[]}, ...raw}
    if (item.split==='holdout') {
      const compact = await prepare(item, resolve('dist'), true)
      Object.assign(views, {B2:compact.B,C2:compact.C})
    }
    for (const row of block) {
      const {route, context, sections} = views[row.arm]
      const label = item.id + ' ' + row.arm
      assert.equal(row.route,route,label)
      assert.deepEqual(row.sections,sections,label)
      assert.equal(row.contextBytes,Buffer.byteLength(context),label)
      assert.equal(row.contextHash,hash(context),label)
      assert.equal(row.promptHash,hash(prompt(item,context)),label)
      verified++
    }
  }
}
await Promise.all([worker(),worker()])
console.log('Verified routes, sections and host prompts:',verified)
