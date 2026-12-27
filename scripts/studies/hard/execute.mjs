import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { run, flags } from './agent.mjs'
import { batch } from './cases.mjs'
import { hash, config } from './protocol.mjs'

export function rows(folder,phase) {
  const path = join(folder,phase+'.jsonl')
  return existsSync(path) ? readFileSync(path,'utf8').trim().split('\n').filter(Boolean).map(s=>JSON.parse(s)) : []
}
export async function execute({phase,folder,types,arms,views,builds=[]}) {
  mkdirSync(folder,{recursive:true})
  const jobs = batch(phase,types,arms)
  const queue = []
  for (const {item,order} of jobs) {
    if (Object.keys(item.files).some(n=>!/^[a-zA-Z0-9][\w.-]*$/.test(n))) throw Error('Invalid path')
    for (const arm of order) queue.push({item,arm})
  }
  const lock = {
    phase,types,arms,config,agent:hash(flags),tasks:hash(jobs),views:hash(views),builds,
    cli:execFileSync('codex',['--version'],{encoding:'utf8'}).trim(),
    script:hash(['protocol','cases','agent','execute'].map(n=>readFileSync(new URL(n+'.mjs',import.meta.url),'utf8'))),
  }
  const path = join(folder,phase+'.lock.json')
  if (!existsSync(path)) writeFileSync(path,JSON.stringify(lock,null,2)+'\n',{flag:'wx'})
  if (hash(JSON.parse(readFileSync(path)))!==hash(lock)) throw Error('Setup changed')
  const seen = rows(folder,phase)
  let failures = 0
  async function worker() {
    while (queue.length && failures<3) {
      const {item,arm} = queue.shift()
      if (seen.some(r=>r.id===item.id && r.arm===arm)) continue
      const result = await run(item,arm,views[item.type][arm])
      appendFileSync(join(folder,phase+'.jsonl'),JSON.stringify({...result,type:item.type})+'\n')
      if (result.status==='infra_error') failures++
      console.log(item.id,arm,result.status,result.pass,result.wrong,result.elapsedMs,result.commands)
    }
  }
  await Promise.all(Array.from({length:config.concurrency},worker))
  if (failures) throw Error('Infrastructure error. Preserve results and check availability.')
}
