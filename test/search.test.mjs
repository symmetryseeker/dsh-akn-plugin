import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const example = JSON.parse(readFileSync('examples/note.json', 'utf8'))
const chinese = {
  family: example.family, title: '请求超时后先查状态',
  strategy: '提交前查询服务端记录，确认没有处理成功再重试。',
  avoid: '没有查询权限时请人工核实。',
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
    for (const q of ['超时', '先查状态', '请求超时后先查状态', '查询权限', '重试', '超时 重试']) {
      assert.deepEqual(await search(q), [digest], q)
    }
    for (const q of ['支付失败', '超时重试', '超时 支付', '超时" OR "支付', '***']) {
      assert.deepEqual(await search(q), [], q)
    }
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
    for (let i = 0; i < 100; i++) await draft({ ...example, title: 'Fix range checks ' + i })
    for (const q of ['range checks', 'fix range checks', 'boundary tests', 'How to fix range checks?']) {
      assert.deepEqual(await search(q), [digest], q)
    }
    for (const q of ['range bug', 'fix checks', 'fix range downloads', 'fix review strategy', 'checks OR unrelated']) {
      assert.deepEqual(await search(q), [], q)
    }
    const strict = await draft({ ...example, title: 'Fix range checks' })
    run('approve', strict.digest)
    assert.deepEqual(await search('fix range checks'), [strict.digest, digest])
  } finally { await close() }
})

test('opening a v3 store upgrades the derived text index without changing approval or object identity', async t => {
  const { dir, store, run } = workspace(t)
  const path = join(dir, 'note.json')
  writeFileSync(path, JSON.stringify(chinese))
  const { digest } = run('draft', path)
  run('approve', digest)
  const before = run('show', digest)
  const db = new DatabaseSync(store)
  try {
    // Restore the original unicode61 input layout for this fixture.
    db.prepare('UPDATE experience_fts SET title=?,summary=?,task=?,recipe=?,cases=? WHERE digest=?')
      .run(before.title, before.summary, JSON.stringify(before.task), JSON.stringify(before.recipe), '[]', digest)
    db.exec('PRAGMA user_version = 3')
    assert.equal(db.prepare('SELECT count(*) AS n FROM experience_fts WHERE experience_fts MATCH ?').get('超时').n, 0)
  } finally { db.close() }
  const { search, close } = await codex(store)
  try {
    assert.deepEqual(await search('超时'), [digest])
    assert.deepEqual(await search('重试'), [digest])
    assert.deepEqual(run('show', digest), before)
  } finally { await close() }
})
