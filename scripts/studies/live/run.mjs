// Run explicitly with the current Codex login. No real agent invocation in CI.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve, join } from 'node:path'
import { prepare } from './context.mjs'
import { run, flags } from './agent.mjs'
import { config, hash, schedule, validate } from './protocol.mjs'
import { cases as data } from './data.mjs'
import { cases as ops } from './ops.mjs'
import { cases as code } from './code.mjs'

const cases = [...data,...ops,...code]
validate(cases)
const [phase, folder, original = 'dist'] = process.argv.slice(2)
if (!['preflight','discovery','holdout'].includes(phase) || !folder) throw Error('Specify phase and a private output directory')
const live = phase !== 'preflight'
const arms = phase === 'holdout' ? ['A','B','C','B2','C2'] : ['A','B','C']
const target = resolve(folder)
mkdirSync(target,{recursive:true})
const file = join(target, phase + '.jsonl')
const lock = join(target,phase + '.lock.json')
const plan = { cases:hash(cases), agent:hash(flags), config, arms,
  cli:live ? execFileSync('codex',['--version'],{encoding:'utf8'}).trim() : null,
  script:hash(['protocol','agent','context','run'].map(n=>readFileSync(new URL(n+'.mjs',import.meta.url),'utf8'))),
  dist:hash(['aen','client','codex'].map(n=>readFileSync(join(original,n+'.js'),'utf8'))),
  candidate:phase==='holdout' ? hash(['aen','client','codex'].map(n=>readFileSync(join('dist',n+'.js'),'utf8'))) : null }
if (phase === 'holdout') {
  const discovery = JSON.parse(readFileSync(join(target,'discovery.lock.json'),'utf8'))
  for (const field of ['cases','agent','config','cli','dist']) {
    if (hash(plan[field]) !== hash(discovery[field])) throw Error('Diagnostic baseline changed: ' + field)
  }
  if (plan.dist === plan.candidate) throw Error('Supply the original dist separately from the candidate')
}
if (live) {
  if (!existsSync(lock)) writeFileSync(lock, JSON.stringify(plan,null,2)+'\n',{flag:'wx'})
  if (hash(JSON.parse(readFileSync(lock))) !== hash(plan)) throw Error('The locked setup has changed')
}
const rows = existsSync(file) ? readFileSync(file,'utf8').trim().split('\n').filter(Boolean).map(s=>JSON.parse(s)) : []
const queue = live ? schedule(cases,phase,arms) : cases.map(item=>({item,order:[]}))
const empty = { route:'none', context:'', lookupMs:0, contextHash:hash(''), contextBytes:0, sections:[] }
let failures = 0
async function worker() {
  while (queue.length && failures < 3) {
    const {item,order} = queue.shift()
    const next = order.filter(arm => !rows.some(r=>r.id===item.id && r.arm===arm))
    if (!next.length && live) continue
    const base = await prepare(item,resolve(original))
    if (!live) {
      console.log(item.id, item.layout, ...Object.values(base).map(v=>v.route+'='+v.contextBytes))
      continue
    }
    const views = { A:empty, ...base }
    if (phase === 'holdout') {
      const candidate = await prepare(item,resolve('dist'),true)
      Object.assign(views, { B2:candidate.B, C2:candidate.C })
    }
    for (const arm of next) {
      if (failures >= 3) break
      const result = await run(item, arm, views[arm])
      appendFileSync(file,JSON.stringify(result)+'\n')
      if (result.status==='infra_error') failures++
      console.log(item.id, arm, result.status, result.route, result.contextBytes, result.pass, result.elapsedMs, result.output)
    }
  }
}
await Promise.all(Array.from({length:config.concurrency},worker))
if (failures) throw Error('Retain and report infrastructure failures. Inspect availability before continuing.')
