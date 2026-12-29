import assert from 'node:assert/strict'
import { mkdtempSync, unlinkSync, rmdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'

// Build the repository's own validators. Only locally authored code enters this bundle.
async function localTools() {
  const dir = mkdtempSync(join(tmpdir(), 'aen-study59-'))
  const outfile = join(dir, 'fixture.cjs')
  await build({
    stdin: { contents: `
      export { finalizeProtocolObject, toObjectRef, sha256, canonicalJson } from '@aen/protocol'
      export { LocalEvidenceStore } from '@aen/local-store'
    `, resolveDir: process.cwd() },
    define: { 'import.meta.url': JSON.stringify(import.meta.url) },
    tsconfig: 'tsconfig.json', platform: 'node', target: 'node22', format: 'cjs', bundle: true, outfile,
  })
  try { return createRequire(import.meta.url)(outfile) }
  finally { unlinkSync(outfile); rmdirSync(dir) }
}
const { finalizeProtocolObject: finalize, toObjectRef: ref, sha256, canonicalJson, LocalEvidenceStore } = await localTools()
export { LocalEvidenceStore }
export const hash = x => sha256(canonicalJson(x))
export const family = 'boxoban-planning'
export const clock = '2026-01-01T00:00:00.000Z' // simulated, not a data collection timestamp

// Exhaustively compare forward triples (player, box, empty) with the
// reversed one-box relaxation on a 3x3 interior, with zero or one wall.
// No benchmark boards, policies, search results or model outputs.
export function supportCheck() {
  const triples = []
  const cells = Array.from({ length: 9 }, (_, i) => i)
  for (const wall of [-1, ...cells]) {
    const open = cells.filter(i => i !== wall)
    const forward = [], backward = []
    for (const p of open) for (const b of open) for (const t of open) {
      if (Math.abs(p % 3 - b % 3) + Math.abs(Math.floor(p/3) - Math.floor(b/3)) !== 1) continue
      if (2*(b%3) === p%3 + t%3 && 2*Math.floor(b/3) === Math.floor(p/3) + Math.floor(t/3))
        forward.push([wall,p,b,t])
    }
    for (const t of open) for (const d of [-3,-1,1,3]) {
      if (Math.abs(d) === 1 && Math.floor((t-2*d)/3) !== Math.floor(t/3)) continue
      if (open.includes(t-d) && open.includes(t-2*d)) backward.push([wall,t-2*d,t-d,t])
    }
    assert.deepEqual(forward.sort(), backward.sort())
    triples.push(...forward)
  }
  assert.equal(triples.length, 84)
  return { count: triples.length, digest: hash(triples) }
}

export function material() {
  const checked = supportCheck()
  const protocolVersion = '0.1', createdAt = clock
  const actor = { actorId: 'urn:aen:study59:geometry-checker', type: 'service' }
  const task = {
    taxonomy: [family], intent: 'Verify reverse push geometry in a local simulator',
    constraints: [], riskClass: 'read_only',
    acceptance: [{ id: 'triples', description: 'All legal single-push triples are recovered', required: true }],
  }
  const redaction = { scannerVersions: {}, transformations: [], residualRisk: 'low', humanReviewed: false }
  const episodeId = 'study59-geometry', sessionDigest = hash(['synthetic-geometry-v1', checked])
  const eventRange = { fromSeq: 0, toSeq: 1 }
  const gap = finalize({
    protocolVersion, objectType: 'evidence_gap_report', reportId: 'study59-gaps', episodeId,
    missing: [], conflicts: [], maximumEvidenceLevel: 'H0', generatedAt: createdAt,
  })
  const episode = finalize({
    protocolVersion, objectType: 'task_episode', episodeId, sessionDigest, eventRange, task,
    boundaryReasons: ['synthetic geometry check only'], outcome: 'success', evidenceGapReportRef: ref(gap),
  })
  const trace = finalize({
    protocolVersion, objectType: 'trace_evidence', evidenceId: 'study59-triples', eventRange,
    episodeDigest: episode.digest, excerpts: [], disclosure: 'digest_only', redaction,
    source: { sessionDigest, harness: 'synthetic-geometry', schemaNamespace: 'urn:aen:study59',
      mappingProfile: 'local', mappingVersion: '1' },
  })
  const revision = finalize({
    protocolVersion, objectType: 'experience_revision', experienceId: 'urn:aen:study59:reverse-match',
    revision: 1, createdAt, relations: [], kind: 'execution_strategy', namespace: 'study59',
    publisher: actor, languages: ['en'], title: 'Reverse push matching',
    summary: 'Use goal distances in a relaxed single-box graph to prioritize search.',
    intendedUses: ['Offline planning verification'], outOfScopeUses: ['real world actuation'],
    knownLimitations: ['Ignores interactions between boxes and player connectivity.'],
    knownFailureModes: ['Finite distance does not imply solvability.'], task,
    claims: [{
      claimId: 'reverse-match-v1', type: 'strategy_works', mode: 'observational', evidenceLevel: 'H0',
      statement: 'From target t reverse a push along d only if t-d and t-2d are floor. Use minimum assignment of reverse distances. Reject states lacking any finite matching.',
      scope: { taskFamilies: [family] }, supportingEvidenceRefs: [ref(trace)], contradictingEvidenceRefs: [],
      falsificationConditions: ['A legal solution exists but has no finite assignment.'],
      assumptions: ['Orthogonal single-box pushes, equal counts of targets and boxes.'],
    }],
    applicability: { taskFamilies: [family] }, evidenceRefs: [ref(trace)], artifactRefs: [],
    governance: { visibility: 'private', owner: actor, dataClasses: [], redistribution: 'none',
      sourcePolicy: 'synthetic local verification', redactionReport: redaction, safetyLabels: [] },
  })
  return { checked, revision, objects: [gap, episode, trace, revision] }
}
