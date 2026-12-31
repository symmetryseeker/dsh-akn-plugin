import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { ShadowJudgmentReview } from '../../../dist/client.js'

const file = name => new URL(name, import.meta.url)
const text = name => readFileSync(file(name), 'utf8').replaceAll('\r\n','\n')
const sha = s => createHash('sha256').update(s).digest('hex')
const lock = JSON.parse(text('inputs.json'))
for (const [path, expected] of Object.entries(lock.files)) assert.equal(sha(text(path)), expected)
assert.equal(new Set(JSON.parse(text('schedules.json'))).size, 35)
if (process.argv[2] === '--verify') {
  console.log('Verified the five-model registration and 35 schedules.')
  process.exit(0)
}
const ledger = JSON.parse(text('partitions.json'))
const votes = ([options,choices,strong]) => ({options,choices,strong})
const calibration = ledger.calibration.map(row => ({votes:votes(row),outcome:row[4]}))
assert.equal(calibration.length, lock.data.train)
const hit = [0,0,0,0,0]
const tiers = hit.map(() => [[1,1],[1,1]])
for (const { votes:v, outcome } of calibration) {
  v.choices.forEach((c,i) => {
    const ok = Number(c === outcome)
    hit[i] += ok
    tiers[i][(v.strong >> i)&1][ok]++
  })
}
const top = hit.indexOf(Math.max(...hit))
function controls(v) {
  const count = Array(Math.max(...v.choices)+1).fill(0)
  const weight = count.slice()
  v.choices.forEach((c,i) => {
    count[c]++
    const [bad,good] = tiers[i][(v.strong >> i)&1]
    weight[c] += Math.round(1e6 * Math.max(0,Math.log((v.options-1)*good/bad)))
  })
  const rank = (arr, margin) => v.choices.map(local =>
    arr[local]+margin >= Math.max(...arr) ? local : arr.indexOf(Math.max(...arr)))
  return { L:v.choices, S:v.choices.map(() => v.choices[top]), V:rank(count,0),
    W:rank(weight,0), H:rank(weight,405465) }
}
const arms = ['L','S','V','W','H','F','N','A']
const header = 'source,receiver,arm,n,correct,gain,loss,changed,reads,audits,updates,net,choices_sha256'
const output = [header]
assert.deepEqual(Object.keys(ledger.heldout).sort(),Object.keys(lock.data.counts).sort())
for (const [src, stream] of Object.entries(ledger.heldout)) {
  assert.equal(stream.length, lock.data.counts[src])
  const scope = 'sha256:'+sha(JSON.stringify([lock.data.train_order,lock.data.models,src]))
  const run = new ShadowJudgmentReview(scope,calibration)
  const totals = hit.map(() => Object.fromEntries(arms.map(arm => [arm,{
    correct:0,gain:0,loss:0,changed:0,reads:0,audits:0,updates:0,path:'',
  }])))
  const due = new Map()
  stream.forEach((row,index) => {
    const receipt = due.get(index) ?? null
    due.delete(index)
    const v = votes(row)
    const r = run.review({scope,index,votes:v,receipt})
    const predicted = {...controls(v), F:r.frozen, N:r.unguarded, A:r.adaptive}
    // Current label first used by the simulator after every policy has committed.
    const outcome = row[4]
    if (r.probe) due.set(index+8,{scope,index,outcome})
    totals.forEach((stats,i) => {
      for (const arm of arms) {
        const s = stats[arm]
        const choice = predicted[arm][i]
        assert.ok(v.choices.includes(choice))
        const ok = choice === outcome, local = v.choices[i] === outcome
        s.correct += Number(ok)
        s.gain += Number(ok && !local)
        s.loss += Number(!ok && local)
        s.changed += Number(choice !== v.choices[i])
        if (arm !== 'L' && arm !== 'S') {
          s.reads += 4
          s.audits += Number(r.probe)
          s.updates += Number(receipt !== null && (arm === 'N' || arm === 'A'))
        }
        s.path += choice
      }
    })
  })
  totals.forEach((stats,i) => {
    for (const arm of arms) {
      const {correct,gain,loss,changed,reads,audits,updates,path} = stats[arm]
      const net = 1000*gain - 1500*loss - changed - reads - audits - updates
      output.push([src,i,arm,stream.length,correct,gain,loss,changed,reads,audits,updates,net,sha(path)].join(','))
    }
  })
}
const body = output.join('\n')+'\n'
if (process.argv[2] === '--write') writeFileSync(file('pools.csv'),body,{flag:'wx'})
else {
  assert.equal(process.argv[2],'--check')
  assert.equal(text('pools.csv'),body)
}
console.log('Verified 35 pools, five receivers, eight policies.')
