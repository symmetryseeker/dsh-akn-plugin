import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { build } from 'esbuild'

const dir = mkdtempSync(join(tmpdir(), 'aen-exclusions-'))
after(() => rmSync(dir, { recursive: true, force: true }))
const bundle = join(dir, 'fixture.cjs')
await build({
  define: { 'import.meta.url': JSON.stringify(import.meta.url) },
  stdin: { contents: `
    export { PostgresHubProjection } from '@aen/hub'
    export { finalizeProtocolObject, evaluateCandidate } from '@aen/protocol'
  `, resolveDir: process.cwd() },
  tsconfig: 'tsconfig.json', platform: 'node', target: 'node22', format: 'cjs', bundle: true, outfile: bundle,
})
const { PostgresHubProjection, finalizeProtocolObject, evaluateCandidate } = createRequire(import.meta.url)(bundle)
const { digest, ...base } = JSON.parse(readFileSync('test/fixtures/aexp-20260820/experience_revision.json', 'utf8'))
const experience = finalizeProtocolObject({
  ...base, title: 'Retry a timed-out job',
  summary: 'Check the queue. Do not retry wire transfers, closed orders or archived jobs. 状态不明时停止。',
  intendedUses: ['Restart recoverable jobs'], outOfScopeUses: ['wire transfers'],
  applicability: { ...base.applicability, excludedConditions: ['closed orders'] },
  claims: base.claims.map(c => ({ ...c, scope: { ...c.scope, excludedConditions: ['archived jobs'] } })),
  recipe: {
    strategy: 'Check the queue', preconditions: [], checkpoints: [], fallbacks: [], stopConditions: ['状态不明。'],
    steps: [{ stepId: 'read', instruction: 'Read job state', riskClass: 'read_only' }],
  },
  governance: { ...base.governance, visibility: 'public' },
})

test('only whole explicit exclusions disqualify a search, without disabling browsing or unrelated claims', () => {
  const match = (query, e = experience) => evaluateCandidate(e, { query }, new Date(), [], [])
  for (const query of [' ＷＩＲＥ   Transfers! ', 'closed\torders', '状态不明', 'archived jobs']) {
    assert.equal(match(query), undefined, query)
  }
  for (const query of [undefined, '', '   ', 'queue', 'transfers', '状态', 'retry closed orders']) {
    assert.equal(match(query)?.compatibility, 'compatible', query)
  }
  const second = { ...base.claims[0], claimId: 'other', evidenceLevel: 'H1' }
  const mixed = { ...experience, claims: [{ ...experience.claims[0], evidenceLevel: 'H2' }, second] }
  assert.equal(match('queue', mixed)?.evidence, 'H2')
  assert.equal(match('archived jobs', mixed)?.evidence, 'H1')
})

test('Hub filters an exclusion echoed in the summary after SQL recall, before ranking', async () => {
  // Simulate the rows returned by SQL. This exercises post-recall decisions, not PostgreSQL tokenization.
  const e = experience
  const row = { digest: e.digest, experience_id: e.experienceId, revision: e.revision, title: e.title,
    summary: e.summary, task_families: e.applicability.taskFamilies, publisher: e.publisher, canonical_json: e, blocked: false }
  const pool = {
    connect() { assert.fail('Unexpected DB connection') },
    async query(sql) {
      if (sql.includes('FROM hub_experience_latest')) return { rows: [row] }
      if (sql.includes("'contention'") || sql.includes('FROM hub_tombstones')) return { rows: [] }
      assert.fail('Unexpected query: ' + sql)
    },
  }
  for (const textSearch of ['postgres_fts', 'portable_test']) {
    const hub = new PostgresHubProjection(pool, { textSearch })
    for (const query of ['wire transfers', 'closed orders', '状态不明', 'archived jobs']) {
      assert.deepEqual(await hub.search({ query }), [], query)
    }
    assert.equal((await hub.search({ query: 'queue' }))[0]?.digest, e.digest)
    assert.equal((await hub.search())[0]?.digest, e.digest)
  }
})
