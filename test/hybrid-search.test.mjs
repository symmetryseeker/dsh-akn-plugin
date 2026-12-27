import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const note = JSON.parse(readFileSync('examples/timeout.json', 'utf8'))
const scope = { taxonomy: [note.family], riskClass: note.riskClass, capabilities: note.requiredCapabilities }

function directory(t) {
  const dir = mkdtempSync(join(tmpdir(), 'aen-hybrid-'))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  return dir
}

async function codex(t) {
  const store = join(directory(t), 'notes.sqlite')
  const cli = (...args) => execFileSync(process.execPath, ['dist/aen.js', '--store', store, ...args], { stdio: 'pipe' })
  const client = new Client({ name: 'aen-hybrid', version: '0.1' })
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ['dist/codex.js', '--store', store] }))
  async function call(name, args) {
    const response = await client.callTool({ name, arguments: args })
    assert.ok(!response.isError, response.content[0].text)
    return JSON.parse(response.content[0].text)
  }
  return {
    close: () => client.close(),
    async save(input) {
      const { digest } = await call('experience_draft', input)
      cli('approve', digest)
      return digest
    },
    reject: digest => cli('reject', digest),
    async search(query, options = {}) {
      return (await call('experience_search', { ...scope, query, ...options })).cards
    },
  }
}

test('Codex retains the operation, context and permissions when expanding a query', async t => {
  const { save, search, reject, close } = await codex(t)
  try {
    const digest = await save(note)
    for (const query of ['超时', '请求超时', '提交超时', '查询状态', '超时后怎么避免重复提交',
      '请求逾时', '核实进度', 'request timed out', 'check server state', 'prevent duplicate submissions after timeout']) {
      const cards = await search(query)
      assert.deepEqual(cards.map(c => c.digest), [digest], query)
      assert.ok(cards[0].scoreExplanation.some(s => s.startsWith('Local lexical match:')))
      assert.deepEqual(cards[0].knownFailureSummary, [note.avoid])
    }
    for (const query of ['支付失败', '内存泄漏', '重试', '重新提交', '超时重试', '自动重试',
      '支付超时', '查询权限', '如何避免重复扣款', 'retry after timeout', 'check order status']) {
      assert.deepEqual(await search(query), [], query)
    }
    for (const options of [{ capabilities: [] }, { capabilities: ['status.write'] }, { taxonomy: ['math'] }]) {
      assert.deepEqual(await search('提交超时', options), [])
    }
    reject(digest)
    assert.deepEqual(await search('查询状态'), [])
  } finally { await close() }
})

test('Codex ranks coverage of both inputs before the slot limit, without overriding exclusions', async t => {
  const { save, search, close } = await codex(t)
  try {
    const first = await save(note)
    const second = await save({ ...note, title: '超时', strategy: '记录超时时长。', avoid: '离线时停用。' })
    const ids = async (...args) => (await search(...args)).map(c => c.digest)
    const options = { abstractIntent: '如何避免重复提交', maxCards: 1 }
    const [card] = await search('超时', options)
    assert.equal(card.digest, first)
    assert.ok(card.scoreExplanation.some(s => s.includes('primary literal') && s.includes('secondary duplicate prevention')))
    assert.deepEqual(await ids('超时', { abstractIntent: '超时' }).then(a => a.sort()), [first, second].sort())
    assert.deepEqual(await ids('unmatched', options), [first])
    assert.deepEqual(await ids('超时', { abstractIntent: '重试' }), [])
    assert.deepEqual(await ids('重试', { abstractIntent: '超时' }), [])
    for (const [query, abstractIntent] of [['超时', '离线时停用'], ['离线时停用', '超时']]) {
      assert.deepEqual(await ids(query, { abstractIntent }), [first])
    }
  } finally { await close() }
})

test('an unrelated domain also expands, with literal matches first and write risk capped', async t => {
  const { save, search, close } = await codex(t)
  try {
    const a = { family: note.family, title: '定位内存泄漏', strategy: '比较两次堆快照。',
      avoid: '采样不完整时停止。', riskClass: 'read_only', requiredCapabilities: [] }
    const expanded = await save(a)
    const literal = await save({ ...a, title: 'Memory leak', strategy: 'Compare retained objects.' })
    await save({ ...a, strategy: 'Update the memory leak test.', riskClass: 'reversible_write' })
    assert.deepEqual((await search('memory leak')).map(c => c.digest), [literal, expanded])
    assert.deepEqual((await search('内存泄漏')).map(c => c.digest), [expanded, literal])
    assert.deepEqual(await search('database memory leak'), [])
  } finally { await close() }
})

test('in-memory stores stay isolated and two lookups intersect claim exclusions before ranking', async t => {
  const bundle = join(directory(t), 'fixture.cjs')
  await build({
    define: { 'import.meta.url': JSON.stringify(import.meta.url) },
    stdin: { contents: `
      export { LocalEvidenceStore, searchLocalExperiences } from '@aen/local-store'
      export { finalizeProtocolObject } from '@aen/protocol'
    `, resolveDir: process.cwd() },
    tsconfig: 'tsconfig.json', platform: 'node', target: 'node22', format: 'cjs', bundle: true, outfile: bundle,
  })
  const { LocalEvidenceStore, searchLocalExperiences, finalizeProtocolObject } = createRequire(import.meta.url)(bundle)
  const { digest, ...base } = JSON.parse(readFileSync('test/fixtures/aexp-20260820/experience_revision.json', 'utf8'))
  const item = finalizeProtocolObject({
    ...base, title: 'Queue history', summary: 'Inspect queue records',
    applicability: { ...base.applicability, excludedConditions: ['closed orders'] },
    claims: ['archived jobs', 'stale jobs'].map((q, i) => ({
      ...base.claims[0], claimId: 'c' + i, evidenceLevel: i ? 'H0' : 'H1',
      scope: { ...base.claims[0].scope, excludedConditions: [q] },
    })),
  })
  const one = new LocalEvidenceStore(':memory:')
  const two = new LocalEvidenceStore(':memory:')
  try {
    assert.equal(one.path, ':memory:')
    one.putBatch({ objects: [{ object: item }] })
    const find = (a, b) => searchLocalExperiences(one, { query: a }, new Date(), undefined, b).cards
    assert.deepEqual(two.searchExperiences('queue'), [])
    assert.equal(find('queue', 'history')[0].maxEvidenceLevel, 'H1')
    assert.equal(find('queue', 'archived jobs')[0].maxEvidenceLevel, 'H0')
    assert.equal(find('archived jobs', 'queue')[0].maxEvidenceLevel, 'H0')
    assert.deepEqual(find('queue', 'closed orders'), [])
    assert.deepEqual(find('closed orders', 'history'), [])
  } finally { one.close(); two.close() }
})
