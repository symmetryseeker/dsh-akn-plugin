import assert from 'node:assert/strict'
import { readFileSync, existsSync, writeFileSync, appendFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { hash,config } from '../hard/protocol.mjs'
import { run,flags } from '../hard/agent.mjs'
import { panels,rows,protocolHash } from './common.mjs'
import { buildHash } from '../hard/context.mjs'

const [folder,dist='dist'] = process.argv.slice(2)
const read = path=>JSON.parse(readFileSync(join(folder,path),'utf8'))
const training = read('train.lock.json')
const cards = read('cards.json')
const jobs = panels(cards)
const waiting = []
for (const {item,order,controls} of jobs) {
  assert.ok(Object.keys(item.files).every(n=>/^[a-zA-Z0-9][\w.-]*$/.test(n)))
  for (const arm of order) waiting.push({item,arm,view:controls[arm]})
}
const lock = {
  cases:hash(jobs), cards:hash(cards), train:hash(rows(folder,'train')), review:hash(read('review.json')),
  config,agent:hash(flags),cli:execFileSync('codex',['--version'],{encoding:'utf8'}).trim(),
  script:protocolHash(),dist:buildHash(dist),tasks:jobs.length,calls:waiting.length,
}
for (const key of ['config','agent','cli']) assert.deepEqual(lock[key],training[key])
const path = join(folder,'trial.lock.json')
if (!existsSync(path)) writeFileSync(path,JSON.stringify(lock,null,2)+'\n',{flag:'wx'})
assert.deepEqual(read('trial.lock.json'),lock)
const prior = rows(folder,'trial')
let errors=0
async function worker() {
  while (waiting.length && errors<3) {
    const {item,arm,view} = waiting.shift()
    if (prior.some(r=>r.id===item.id && r.arm===arm)) continue
    const result = await run(item,arm,view)
    appendFileSync(join(folder,'trial.jsonl'),JSON.stringify(result)+'\n')
    if (result.status==='infra_error') errors++
    console.log(item.id,arm,result.status,result.elapsedMs)
  }
}
await Promise.all(Array.from({length:config.concurrency},worker))
if (errors) throw Error('Preserve and report infrastructure failures')
