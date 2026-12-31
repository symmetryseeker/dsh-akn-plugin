import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {fileURLToPath} from 'node:url'
import {CertifiedReviewWaves,prepareBinaryReviews} from '../../../dist/client.js'

const file = path => new URL(path,import.meta.url)
const text = path => readFileSync(file(path),'utf8').replaceAll('\r\n','\n')
const hash = s => createHash('sha256').update(s).digest('hex')
const digest = x => 'sha256:'+hash(JSON.stringify(x))
const frozen = JSON.parse(text('inputs.json'))
for (const [path,expected] of Object.entries(frozen.files)) assert.equal(hash(text(path)),expected,path)
const inputs = JSON.parse(text('../waves/inputs.json'))
const weights = JSON.parse(text('../waves/summary.json')).weights
const roster = inputs.names.map((name,i)=>({origin:digest(name),weights:weights[i]}))
const config = {roster,margin:405465,order:'max_weight',options:2}
const generation = digest(config)
const policy = {...config,generation}
const modes = ['isolated','shared']
const cells = modes.flatMap(m=>['B','C','U','P','F'].map(x=>x+'_'+m))
const design = cells.map((_,i)=>[0,1,9,2,8,3,7,4,6,5].map(k=>cells[(i+k)%10]))
const full = roster.map((_,i)=>[0,1,2,3,4].filter(j=>i!==j).sort((a,b)=>
  Math.max(...weights[b])-Math.max(...weights[a]) || a-b))
const expected = {selective:[],all:[]}
for (const row of text('../waves/traces.csv').trimEnd().split('\n').slice(1)) {
  const [,t,i,,,waves,decision] = row.split(',')
  assert.equal(5*Number(t)+Number(i),expected.all.length)
  expected.selective.push(waves+':'+decision)
  expected.all.push(full[i].join('')+':'+decision)
}
assert.equal(expected.all.length,4375)
const command = process.argv[2]
if (command==='--verify') {
  console.log('Planning benchmark inputs verified')
  process.exit(0)
}
if (command==='--measure') {
  const blocks = design.map((_,i)=>JSON.parse(execFileSync(process.execPath,
    [fileURLToPath(import.meta.url),'--block',String(i)],{encoding:'utf8',stdio:['ignore','pipe','inherit']})))
  const {version,platform,arch} = process
  writeFileSync(file('timings.json'),JSON.stringify({
    version,platform,arch,sqlite:process.versions.sqlite,blocks},null,2)+'\n',{flag:'wx'})
  process.exit(0)
}
assert.ok(command==='--check'||command==='--block')

// One local, in-memory store per child process. Gold is never inserted.
// The adapter knows each receiver's own vote but fetches peers only on demand.
const db = new DatabaseSync(':memory:')
db.exec('CREATE TABLE ballots(task INT,slot INT,answer INT,tier INT,PRIMARY KEY(task,slot)) WITHOUT ROWID')
const insert = db.prepare('INSERT INTO ballots VALUES(?,?,?,?)')
const queries = Array.from({length:4},(_,i)=>db.prepare(
  'SELECT slot,answer,tier FROM ballots WHERE task=? AND slot IN ('+Array(i+1).fill('?').join(',')+')'))
const tasks = JSON.parse(text('../waves/panels.json')).test.flat().map(([votes,mask],t)=>
  roster.map((_,i)=>{
    const answer = (votes>>i)&1, tier = (mask>>i)&1
    insert.run(t,i,answer,tier)
    return {scope:digest([generation,t,i]),answer,tier}
  }))
assert.equal(tasks.length,875)

function sweep(cell) {
  const [arm,mode] = cell.split('_')
  const force = arm==='P'||arm==='F'
  const shared = mode==='shared'
  const reusable = arm==='C'||arm==='P' ? prepareBinaryReviews(policy) : null
  let requested = 0, misses = 0, calls = 0, waves = 0
  const paths = []
  for (let t=0;t<tasks.length;t++) {
    // Synthetic equal authorization within this one task. A receiver's own
    // ballot is never used to seed the store for another receiver.
    const cache = shared ? new Map() : null
    for (let receiver=0;receiver<5;receiver++) {
      const {scope,answer,tier:localTier} = tasks[t][receiver]
      const instance = arm==='U' ? prepareBinaryReviews(policy) : reusable
      const row = {scope,receiver,localTier,limit:4,fullAudit:force||t%4===0}
      const run = arm==='B' ? new CertifiedReviewWaves({...config,...row}) : instance?.start({generation,...row})
      let next = run ? run.step(scope) : {kind:'read',slots:full[receiver]}
      const known = [null,null]
      known[answer] = receiver
      const path = []
      while (next.kind==='read') {
        const ids = next.slots
        waves++
        requested += ids.length
        path.push(ids.join(''))
        const fetched = cache ?? new Map()
        const need = ids.filter(i=>!fetched.has(i))
        if (need.length) {
          misses += need.length
          calls++
          for (const result of queries[need.length-1].all(t,...need)) fetched.set(result.slot,result)
        }
        // F is deliberately favorable to full reads. It trusts raw local
        // SQLite values and omits the protocol/receipt validation entirely.
        if (!run) {
          let lead = config.margin+weights[receiver][localTier]
          for (const slot of ids) {
            const vote = fetched.get(slot)
            lead += (vote.answer===answer?1:-1)*weights[slot][vote.tier]
          }
          paths.push(path.join('|')+':'+(lead<0?1-answer:answer))
          break
        }
        const replies = ids.map(slot=>{
          const vote = fetched.get(slot)
          const sameAs = known[vote.answer]
          if (sameAs===null) known[vote.answer]=slot
          return {scope,slot,tier:vote.tier,sameAs}
        })
        next = run.step(scope,replies)
      }
      if (run) {
        if (next.kind!=='decided') throw new Error('Unexpected deferral')
        paths.push(path.join('|')+':'+known.indexOf(next.reference))
      }
      if (arm==='U') instance.retire()
    }
  }
  reusable?.retire()
  return {paths,requested,misses,calls,waves}
}

function execute(cell,timed) {
  const initial = timed ? process.cpuUsage() : null
  const start = timed ? process.hrtime.bigint() : null
  const {paths,...counts} = sweep(cell)
  const wall_ns = timed ? Number(process.hrtime.bigint()-start) : null
  const cpu_us = timed ? process.cpuUsage(initial) : null
  const all = ['P','F'].includes(cell[0])
  assert.deepEqual(paths,all?expected.all:expected.selective)
  assert.equal(counts.requested,all?17500:11259)
  assert.equal(counts.waves,all?4375:5722)
  assert.equal(counts.misses,cell.endsWith('_shared')?(all?4375:3059):counts.requested)
  return {cell,wall_ns,cpu_us,...counts,trace:hash(paths.join('\n'))}
}
if (command==='--check') {
  const saved = JSON.parse(text('timings.json'))
  assert.deepEqual(saved.blocks.map(rows=>rows.map(r=>r.cell)),design)
  for (const cell of cells) {
    const actual = execute(cell,false)
    for (const block of saved.blocks) {
      const row = block.find(r=>r.cell===cell)
      assert.deepEqual({...row,wall_ns:null,cpu_us:null},actual)
    }
  }
  console.log('Reproduced all 10 schedules, traces, SQL calls and read counts.')
} else {
  const sequence = design[Number(process.argv[3])]
  for (const cell of sequence) execute(cell,false)
  console.log(JSON.stringify(sequence.map(cell=>execute(cell,true))))
}
db.close()
