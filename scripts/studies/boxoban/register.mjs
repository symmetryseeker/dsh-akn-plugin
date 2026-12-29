import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createTaskCapsule, pairedRouteDigest } from '../../../dist/client.js'
import { files, hex, inventory, readLevels, release } from './levels.mjs'
import { clock, family, hash, material } from './material.mjs'
import { design, scenarios } from './power.mjs'

const archive = new URL('registration.json', import.meta.url)
const policyText = readFileSync('docs/study-59-plan.md', 'utf8').replaceAll('\r\n', '\n')
export const policyDigest = 'sha256:' + hex(policyText)
export const pullOrder = ['never', 'immediate', 'wall', 'stall-8', 'stall-32', 'stall-128']
const id = k => '00000059-0000-4000-8000-' + String(k).padStart(12, '0')

export function taskCapsule(i) {
  return createTaskCapsule({
    now: clock, ttlSeconds: 3600, riskClass: 'read_only', taxonomy: [family],
    abstractIntent: 'Verify Boxoban planning on held-out puzzle ' + i,
    constraints: [], acceptanceTraits: [], omittedSensitiveFields: ['rawPrompt'],
  })
}

export function planFor(index) {
  const { revision } = material()
  const { correction, regression, ...controls } = design
  const group = new Map(index.duplicates.flatMap(g => g.map(i => [i, g[0]])))
  const pools = new Map()
  for (let i = 0; i < index.testCount; i++) {
    const leader = group.get(i) ?? i
    if (!pools.has(leader)) pools.set(leader, {
      poolDigest: hash(['wall-group', files.test, leader]),
      sharedInputs: [hash(['layout', files.test, leader])], tasks: [],
    })
    pools.get(leader).tasks.push({
      taskDigest: hash([files.test, i]), capsuleDigest: taskCapsule(i).digest,
      windowId: id(3*i), pullId: id(3*i+1), pushId: id(3*i+2),
    })
  }
  return {
    design: {
      scopeDigest: hash(['isolated-study59', release]), receiverDigest: hash('weighted-push-search-v1'),
      stratumDigest: hash(['unfiltered', files.test]), policyDigest,
      evaluatorDigest: hash(['independent-move-replay-v1', policyDigest]),
      values: { correction, regression }, pushProbability: 0.5,
    },
    environmentDigest: hash([family, 'node24', release, policyDigest]),
    retrievalDigest: hash(['calibration-rule-v1', files.valid, index.excluded, pullOrder, policyDigest]),
    revisionDigest: revision.digest, claimId: revision.claims[0].claimId,
    startsAt: clock, expiresAt: '2026-01-01T01:00:00.000Z', ...controls, pools: [...pools.values()],
  }
}

export function registration(index) {
  assert.equal(index.testCount, 1000)
  assert.equal(index.validCount, 1000)
  assert.equal(index.calibrationPools + index.excluded.length, index.validCount)
  const plan = planFor(index)
  assert.equal(plan.pools.length, index.testPools)
  return {
    study: 59, phase: 'pre-score', release, files, index, policyDigest, pullOrder,
    revisionDigest: plan.revisionDigest, supportCheck: material().checked,
    pairedRouteDigest: pairedRouteDigest(plan), design,
    planningOnly: [...scenarios(index.testPools), ...scenarios(Math.floor(index.testPools / 2))],
  }
}

export const saved = () => JSON.parse(readFileSync(archive, 'utf8'))
if (resolve(process.argv[1] ?? '.') === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2] ?? '--check'
  assert.ok(['--freeze','--check','--check-data'].includes(mode))
  const index = mode === '--check' ? saved().index : inventory(readLevels('valid'), readLevels('test'))
  const result = registration(index)
  if (mode === '--freeze') writeFileSync(archive, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' })
  else assert.deepEqual(result, saved())
  console.log(mode, result.pairedRouteDigest, result.index)
}
