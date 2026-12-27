// Explicit opt-in only. Nothing in the offline scorer invokes Codex.
import { execFileSync } from 'node:child_process'
import { existsSync,appendFileSync,writeFileSync,readFileSync,mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { run, flags } from '../hard/agent.mjs'
import { config, hash } from '../hard/protocol.mjs'
import { training, types, assessTraining, view, rows } from './common.mjs'

const [folder,...extra] = process.argv.slice(2)
if (!folder || extra.some(name=>!types.includes(name))) throw Error('Specify output directory and optional extra training families')
mkdirSync(folder,{recursive:true})
const source = extra.length ? extra : types
const queue = source.flatMap(t=>(extra.length?[83,84]:[81,82]).map(seed=>training(t,seed)))
const base = view(null,'generic')
const lock = {types:source,tasks:hash(queue),view:hash(base),config,agent:hash(flags),
  cli:execFileSync('codex',['--version'],{encoding:'utf8'}).trim()}
const path = join(folder,extra.length?'extra.lock.json':'train.lock.json')
if (!existsSync(path)) writeFileSync(path,JSON.stringify(lock,null,2)+'\n',{flag:'wx'})
if (hash(JSON.parse(readFileSync(path)))!==hash(lock)) throw Error('Training setup changed')
const prior = rows(folder,'train')
let errors = 0
async function worker() {
  while(queue.length && errors<3) {
    const item = queue.shift()
    if (prior.some(r=>r.id===item.id)) continue
    const result = await run(item,'T',base)
    const pass = result.status==='completed' && assessTraining(item,result.answer)
    // The ordinary grader treats the two retrospective fields as extra.
    const {wrong,...record}=result
    appendFileSync(join(folder,'train.jsonl'),JSON.stringify({...record,pass})+'\n')
    if (result.status==='infra_error') errors++
    console.log(item.id,pass,result.status,result.elapsedMs)
  }
}
await Promise.all(Array.from({length:config.concurrency},worker))
if (errors) throw Error('Preserve infrastructure failures')
