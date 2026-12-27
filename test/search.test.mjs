import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const example = JSON.parse(readFileSync('examples/note.json', 'utf8'))
const chinese = {
  family: example.family, title: '请求超时后先查状态',
  strategy: '提交前查询服务端记录，确认没有处理成功再重试。',
  avoid: '没有查询权限时请人工核实，不要自动重试。',
  riskClass: 'reversible_write',
}

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'aen-search-'))
  const store = join(dir, 'test.sqlite')
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  const run = (...args) => JSON.parse(execFileSync(process.execPath, ['dist/aen.js', '--store', store, ...args],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))
  return { dir, store, run }
}

async function codex(store) {
  const client = new Client({ name: 'aen-search-test', version: '0.1' })
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ['dist/codex.js', '--store', store] }))
  async function call(name, args) {
    const response = await client.callTool({ name, arguments: args })
    assert.ok(!response.isError, response.content[0].text)
    return JSON.parse(response.content[0].text)
  }
  return {
    close: () => client.close(),
    draft: note => call('experience_draft', note),
    async search(query) {
      const result = await call('experience_search', { taxonomy: [example.family], riskClass: example.riskClass, query })
      return result.cards.map(card => card.digest)
    },
  }
}

test('Codex finds contiguous Han phrases inside approved notes and honors withdrawal', async t => {
  const { store, run } = workspace(t)
  const { draft, search, close } = await codex(store)
  try {
    const { digest } = await draft(chinese)
    assert.deepEqual(await search('超时'), [])
    run('approve', digest)
    for (const q of ['超时', '先查状态', '请求超时后先查状态', '重试', '超时 重试']) {
      assert.deepEqual(await search(q), [digest], q)
    }
    for (const q of ['查询权限', '超时 查询权限', '自动重试', '支付失败', '超时重试', '超时 支付', '超时" OR "支付', '***']) {
      assert.deepEqual(await search(q), [], q)
    }
    const permission = await draft({ ...chinese, title: '核验查询权限', strategy: '检查当前角色的查询权限。' })
    run('approve', permission.digest)
    assert.deepEqual(await search('查询权限'), [permission.digest])
    assert.equal(run('show', digest).recipe.stopConditions[0], chinese.avoid)
    run('reject', digest)
    assert.deepEqual(await search('重试'), [])
  } finally { await close() }
})

test('Codex prioritizes strict English matches and paginates past stronger unapproved matches', async t => {
  const { store, run } = workspace(t)
  const { draft, search, close } = await codex(store)
  try {
    const { digest } = await draft(example)
    run('approve', digest)
    for (let i = 0; i < 100; i++) await draft({
      ...example, title: 'Fix range checks ' + i, strategy: 'Check the lower endpoint at offset ' + i,
    })
    for (const q of ['range checks', 'fix range checks', 'boundary tests', 'How to fix range checks?', 'code-repair']) {
      assert.deepEqual(await search(q), [digest], q)
    }
    for (const q of ['range bug', 'fix checks', 'fix range downloads', 'fix review strategy', 'checks OR unrelated',
      'inclusive', 'specification', 'strategy', 'constraints', 'stepId', 'riskClass', 'stopConditions', 'reversible_write']) {
      assert.deepEqual(await search(q), [], q)
    }
    const strict = await draft({ ...example, title: 'Fix range checks', strategy: 'Review the lower endpoint.' })
    run('approve', strict.digest)
    assert.deepEqual(await search('fix range checks'), [strict.digest, digest])
  } finally { await close() }
})

for (const version of [3, 4]) test(`v${version} migration rebuilds only affirmative search fields and preserves approval`, async t => {
  const { dir, store, run } = workspace(t)
  const path = join(dir, 'note.json')
  writeFileSync(path, JSON.stringify(chinese))
  const { digest } = run('draft', path)
  run('approve', digest)
  const before = run('show', digest)
  const db = new DatabaseSync(store)
  try {
    // v3 used raw fields. v4 additionally indexed overlapping Han pairs.
    const oldText = s => version === 3 ? s : s.replace(/\p{Script=Han}{2,}/gu, run =>
      ' ' + Array.from(run).slice(1).map((c, i) => run[i] + c).join(' ') + ' ')
    db.prepare('UPDATE experience_fts SET title=?,summary=?,task=?,recipe=?,cases=? WHERE digest=?')
      .run(oldText(before.title), oldText(before.summary), oldText(JSON.stringify(before.task)),
        oldText(JSON.stringify(before.recipe)), '[]', digest)
    db.exec(`DROP TABLE local_learning_sources; DROP TABLE local_peer_reads; DROP INDEX feedback_peer_strategy_idx; PRAGMA user_version = ${version}`)
    const count = db.prepare('SELECT count(*) AS n FROM experience_fts WHERE experience_fts MATCH ?')
    assert.equal(count.get('超时').n, version === 3 ? 0 : 1)
    assert.equal(count.get('stopConditions').n, 1)
    if (version === 4) assert.equal(count.get('"查询 询权 权限"').n, 1)
  } finally { db.close() }
  const { search, close } = await codex(store)
  try {
    assert.deepEqual(await search('超时'), [digest])
    assert.deepEqual(await search('重试'), [digest])
    assert.deepEqual(await search('查询权限'), [])
    assert.deepEqual(await search('stopConditions'), [])
    assert.deepEqual(run('show', digest), before)
  } finally { await close() }
  const upgraded = new DatabaseSync(store, { readOnly: true })
  try {
    assert.equal(upgraded.prepare('PRAGMA user_version').get().user_version, 7)
    assert.equal(upgraded.prepare('SELECT count(*) AS n FROM experience_fts WHERE digest=?').get(digest).n, 1)
  } finally { upgraded.close() }
})

test('the SQLite index admits positive case prose, never counterexamples or control fields', async t => {
  const { dir, store } = workspace(t)
  const bundle = join(dir, 'fixture.cjs')
  await build({
    define: { 'import.meta.url': JSON.stringify(import.meta.url) },
    stdin: { contents: `
      export { LocalEvidenceStore } from '@aen/local-store'
      export { finalizeProtocolObject } from '@aen/protocol'
    `, resolveDir: process.cwd() },
    tsconfig: 'tsconfig.json', platform: 'node', target: 'node22', format: 'cjs', bundle: true, outfile: bundle,
  })
  const { LocalEvidenceStore, finalizeProtocolObject } = createRequire(import.meta.url)(bundle)
  const { digest, ...base } = JSON.parse(readFileSync('test/fixtures/aexp-20260820/experience_revision.json', 'utf8'))
  const item = { contextSummary: 'handoff', actionSummary: 'observe', outcomeSummary: 'verified',
    traceEvidenceRefs: [], redaction: base.governance.redactionReport }
  const experience = finalizeProtocolObject({
    ...base, knownFailureModes: ['staleness'], outOfScopeUses: ['billing'],
    cases: [{
      positive: { ...item, caseId: 'green', failureSignals: ['alarm'] },
      negative: { ...item, caseId: 'red', actionSummary: 'resubmit', outcomeSummary: 'duplicate' },
      difference: 'ambiguity',
    }],
  })
  const local = new LocalEvidenceStore(store)
  try {
    local.putBatch({ objects: [{ object: experience }] })
    for (const q of ['handoff', 'observe', 'verified']) assert.equal(local.searchExperiences(q).length, 1, q)
    for (const q of ['staleness', 'billing', 'alarm', 'resubmit', 'duplicate', 'ambiguity', 'green', 'traceEvidenceRefs']) {
      assert.equal(local.searchExperiences(q).length, 0, q)
    }
  } finally { local.close() }
})
