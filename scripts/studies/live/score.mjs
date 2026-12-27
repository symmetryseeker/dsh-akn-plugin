import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { config, grade, hash, prompt, schedule, validate } from './protocol.mjs'
import { flags } from './agent.mjs'
import { cases as data } from './data.mjs'
import { cases as ops } from './ops.mjs'
import { cases as code } from './code.mjs'

const tasks = [...data,...ops,...code]
const sum = list => list.reduce((a,b) => a+b, 0)
function stats(list) {
  if (!list.length) return null
  const sorted = [...list].sort((a,b)=>a-b)
  const i = Math.floor(list.length/2)
  return { n:list.length, total:sum(list), median:list.length%2 ? sorted[i] : (sorted[i-1]+sorted[i])/2 }
}
function armStats(rows) {
  const measured = rows.filter(r => r.input !== null && r.output !== null && r.cached !== null)
  return {
    n:rows.length, pass:rows.filter(r => r.pass).length, failures:rows.filter(r=>!r.pass).map(r=>[r.id,r.status,r.wrong]),
    missingUsage:rows.filter(r=>!measured.includes(r)).map(r=>r.id),
    delivered:rows.filter(r=>r.contextBytes).length, peerLookups:rows.filter(r=>r.route==='peer').length,
    peerDelivered:rows.filter(r=>r.route==='peer' && r.contextBytes).length,
    input:stats(measured.map(r=>r.input)), cached:stats(measured.map(r=>r.cached)),
    output:stats(measured.map(r=>r.output)), tokens:stats(measured.map(r=>r.input+r.output)),
    uncachedAndOutput:stats(measured.map(r=>r.input-r.cached+r.output)),
    commands:stats(rows.map(r=>r.commands)), wallMs:stats(rows.map(r=>r.elapsedMs+r.lookupMs)),
    contextBytes:stats(rows.map(r=>r.contextBytes)), lookupMs:stats(rows.map(r=>r.lookupMs)),
  }
}
export function paired(rows, before, after) {
  const index = new Map(rows.filter(r=>r.arm===before).map(r=>[r.id,r]))
  const pairs = rows.filter(r=>r.arm===after).map(y=>[index.get(y.id),y])
  assert.equal(pairs.length,index.size)
  assert.ok(pairs.every(([a])=>a) && new Set(pairs.map(([,b])=>b.id)).size===pairs.length)
  const ids = predicate => pairs.filter(([a,b])=>predicate(a,b)).map(([a])=>a.id)
  const corrected = ids((a,b)=>!a.pass && b.pass)
  const regressed = ids((a,b)=>a.pass && !b.pass)
  const matched = pairs.filter(([a,b])=>a.status!=='infra_error' && b.status!=='infra_error')
  const changed = matched.filter(([a,b])=>a.promptHash!==b.promptHash)
  return { n:pairs.length, corrected, regressed, net:corrected.length-regressed.length,
    complete:matched.length, completeNet:sum(matched.map(([a,b])=>Number(b.pass)-Number(a.pass))),
    differentPrompt:changed.length, differentPromptNet:sum(changed.map(([a,b])=>Number(b.pass)-Number(a.pass))),
    flipsOnSamePrompt:ids((a,b)=>a.promptHash===b.promptHash && a.pass!==b.pass),
    shorterNonempty:ids((a,b)=>b.contextBytes>0 && b.contextBytes<a.contextBytes).length,
  }
}
export function score(folder, split) {
  assert.ok(['discovery','holdout'].includes(split))
  validate(tasks)
  const read = ext => readFileSync(join(folder,split+ext),'utf8')
  const lock = JSON.parse(read('.lock.json'))
  const rows = read('.jsonl').trim().split('\n').map(s=>JSON.parse(s))
  assert.equal(hash(tasks),lock.cases)
  assert.equal(hash(flags),lock.agent)
  assert.deepEqual(lock.config,config)
  const holdout = split==='holdout'
  if (holdout) {
    const discovery = JSON.parse(readFileSync(join(folder,'discovery.lock.json'),'utf8'))
    for (const name of ['cases','agent','config','cli','dist']) assert.deepEqual(lock[name],discovery[name])
    assert.match(lock.candidate,/^[a-f0-9]{64}$/)
    assert.notEqual(lock.candidate,lock.dist)
  } else assert.equal(lock.candidate,null)
  assert.deepEqual(lock.arms,holdout ? ['A','B','C','B2','C2'] : ['A','B','C'])
  const jobs = schedule(tasks,split,lock.arms)
  assert.equal(rows.length,jobs.length*lock.arms.length,'Missing or extra trials')
  for (const {item,order} of jobs) {
    const block = rows.filter(row=>row.id===item.id)
    assert.deepEqual(block.map(r=>r.arm),order,'Wrong order or duplicate trial for '+item.id)
    for (const row of block) {
      assert.ok(['completed','command_budget','no_shell','timeout','infra_error','stdin'].includes(row.status))
      for (const key of ['commands','successfulCommands','lookupMs','elapsedMs','contextBytes']) {
        assert.ok(Number.isSafeInteger(row[key]) && row[key]>=0,key)
      }
      assert.ok(row.successfulCommands<=row.commands)
      assert.match(row.contextHash,/^[a-f0-9]{64}$/)
      assert.match(row.promptHash,/^[a-f0-9]{64}$/)
      assert.ok((row.arm==='A' ? ['none'] : row.arm.startsWith('B') ? ['local'] : ['local','peer']).includes(row.route))
      assert.ok(row.arm!=='A' || row.contextBytes===0)
      if (!row.contextBytes) {
        assert.equal(row.promptHash,hash(prompt(item,'')))
        assert.equal(row.contextHash,hash(''))
        assert.deepEqual(row.sections,[])
      } else assert.deepEqual(row.sections,['card','recipe'])
      if (row.status==='completed') {
        assert.ok(row.successfulCommands>0 && row.commands<=config.maxCommands)
        assert.ok(Number.isInteger(row.input) && Number.isInteger(row.output) && Number.isInteger(row.cached))
        assert.ok(row.input>=row.cached && row.cached>=0 && row.output>=0)
      }
      const checked = grade(item.expected,row.answer)
      assert.equal(row.pass, row.status==='completed' && checked.pass)
      assert.deepEqual(row.wrong,checked.wrong)
    }
  }
  const contrasts = [['B','A'],['C','B'],['C','A']]
  if (holdout) contrasts.push(['B2','B'],['C2','C'],['B2','A'],['C2','B2'],['C2','A'])
  return { arms:Object.fromEntries(lock.arms.map(arm=>[arm,armStats(rows.filter(r=>r.arm===arm))])),
    comparisons:Object.fromEntries(contrasts.map(([b,a])=>[b+'-'+a,paired(rows,a,b)])) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const folder = process.argv[2] ?? fileURLToPath(new URL('./results/',import.meta.url))
  for (const split of process.argv[3] ? [process.argv[3]] : ['discovery','holdout']) {
    console.log(JSON.stringify({split,...score(folder,split)}, null, 2))
  }
}
