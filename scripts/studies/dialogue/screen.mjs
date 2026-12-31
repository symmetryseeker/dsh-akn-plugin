// Prospective development design, not a delivery record. No grants, offers or live agents.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { boundPairedFeasibility, pairedOpportunityFrontier, pairedRouteDigest } from '../../../dist/client.js'

const file = name => new URL(name, import.meta.url)
const text = name => readFileSync(file(name),'utf8').replaceAll('\r\n','\n')
const sha = s => createHash('sha256').update(s).digest('hex')
const hash = (...args) => 'sha256:' + sha(JSON.stringify(args))
const id = i => '00000060-0000-4000-8000-' + String(i).padStart(12,'0')
const lock = JSON.parse(text('inputs.json'))
assert.equal(lock.phase, 'pre-score-development')
for (const [name,h] of Object.entries(lock.source)) assert.equal(sha(text(name)),h)
const design = {
  correction: 1, regression: 1.5, armCostCap: 0.005, minimumNet: 0.010,
  familySize: 1, familyAlpha: 0.05, savingCeiling: -0.001,
}
const { correction, regression, savingCeiling, ...terms } = design
const scope = sha(text('inputs.json'))
const split = lock.splits.screen
let serial = 0
const pools = split.sizes.map((size,p) => ({
  poolDigest: hash(scope,'pool',p), sharedInputs: [hash(split.roster,'history',p)],
  tasks: Array.from({length:size}, (_,k) => {
    const j = serial++
    return {
      taskDigest: hash(split.roster,'frame',p,k), capsuleDigest: hash(scope,'pilot-only',j),
      windowId: id(3*j), pullId: id(3*j+1), pushId: id(3*j+2),
    }
  }),
}))
assert.equal(serial,split.frames)
assert.equal(pools.length,split.pools)
const plan = {
  design: {
    scopeDigest: hash(scope,'pilot'), receiverDigest: hash(scope,'fixed-naive-bayes'),
    stratumDigest: hash(scope,'screen'), policyDigest: hash(scope,'uncertain'),
    evaluatorDigest: hash(scope,'active-intent'), values: { correction, regression }, pushProbability: 0.5,
  },
  // IDs, time window and revision describe the design only, not operational AEXP objects.
  environmentDigest: hash(scope,'offline'), retrievalDigest: hash(scope,'choice-calibration'),
  revisionDigest: hash(scope,'history-selector-v1'), claimId: 'dialogue-context-60',
  startsAt: '2026-01-01T00:00:00.000Z', expiresAt: '2026-01-01T01:00:00.000Z', pools, ...terms,
}
const designRecord = {
  phase: 'development-planning-only', inputSHA256: scope, pairedRouteDigest: pairedRouteDigest(plan),
  assumptions: { ...design, pools: pools.length },
  frontier: pairedOpportunityFrontier({ ...design, pools: pools.length }),
}
const mode = process.argv[2]
assert.equal(process.argv.length,3)
assert.ok(['--freeze','--verify','--record','--check'].includes(mode))
function persist(name, data, save) {
  const raw = JSON.stringify(data, (_,x) => typeof x === 'number' ? Number(x.toPrecision(12)) : x, 2)+'\n'
  if (save) writeFileSync(file(name),raw,{flag:'wx'})
  else assert.equal(text(name),raw)
}
persist('design.json',designRecord,mode === '--freeze')
if (mode === '--record' || mode === '--check') {
  const stats = JSON.parse(text('pull.json'))
  const [header, ...lines] = text('screen.csv').trimEnd().split('\n')
  assert.equal(header,'pool,frame,passed,lag,offer_lag,changed')
  const rawRows = lines.map(line => {
    assert.match(line,/^\d+,\d+,[01],[0-6],[0-6],[01]$/)
    return line.split(',').map(Number)
  })
  assert.equal(sha(JSON.stringify(rawRows)),stats.screenDigest)
  assert.equal(lines.length,split.frames)
  const rows = []
  let offered = 0, changed = 0
  for (const [p,pool] of pools.entries()) for (const [k,task] of pool.tasks.entries()) {
    const [poolId,frame,passed,lag,offer,diff] = rawRows[rows.length]
    assert.equal(poolId,p)
    assert.equal(frame,k)
    if (diff) assert.ok(offer && offer !== lag)
    if (!diff && offer) assert.ok(lag)
    offered += Number(offer > 0)
    changed += diff
    rows.push({
      taskDigest: task.taskDigest, pullPassed: !!passed, pullCost: lag ? 0.004 : 0.001,
      exposure: diff ? {kind:'eligible',minimumPushCost:0.005} : {kind:'invariant',minimumExtraCost:0.001},
    })
  }
  const bounds = boundPairedFeasibility(plan,designRecord.pairedRouteDigest,rows)
  const result = {
    phase: 'baseline-only', selected: stats.winner, offerConditions: offered,
    changedContexts: changed, screenDigest: stats.screenDigest, bounds,
  }
  persist('bounds.json',result,mode === '--record')
  console.log('Baseline-only bounds',result)
} else console.log('Bound pilot roster',designRecord)
