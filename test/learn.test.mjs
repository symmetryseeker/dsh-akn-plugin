import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const example = JSON.parse(readFileSync('examples/learning.json', 'utf8'))
const [first, second, third, correction, verification] = example.events

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'aen-learn-'))
  const clients = []
  t.after(async () => {
    // On Windows, a child holding the SQLite file open prevents directory removal.
    await Promise.all(clients.map(client => client.close()))
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  })
  const store = join(dir, 'notes.sqlite')
  const cli = (...args) => JSON.parse(execFileSync(process.execPath, ['dist/aen.js', '--store', store, ...args],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))
  function learn(input) {
    const file = join(dir, 'input.json')
    writeFileSync(file, JSON.stringify(input))
    return cli('learn', file)
  }
  async function codex(...flags) {
    const client = new Client({ name: 'learning-test', version: '0.1' })
    clients.push(client)
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: ['dist/codex.js', '--store', store, ...flags], stderr: 'inherit',
    }))
    return client
  }
  return { cli, learn, store, codex }
}

test('a reported recovery produces traceable private H0 guidance with checks, never a measured outcome', t => {
  const { cli, learn, store } = workspace(t)
  const result = cli('learn', 'examples/learning.json')
  assert.equal(result.created, true)
  assert.equal(result.trigger, 'repeated_failure')
  assert.equal(result.requiresLocalReview, true)
  const note = cli('show', result.digest)
  assert.equal(note.publisher.type, 'service')
  assert.equal(note.governance.visibility, 'private')
  assert.equal(note.governance.redistribution, 'none')
  assert.equal(note.claims[0].evidenceLevel, 'H0')
  assert.equal(note.task.riskClass, 'read_only')
  assert.equal(note.applicability.requiredCapabilities[0].path, 'status.read')
  assert.ok(note.recipe.strategy.includes(correction.action))
  assert.ok(note.recipe.preconditions.some(p => p.description === first.signal && p.required))
  assert.ok(note.recipe.preconditions.some(p => p.description.includes('status.read') && p.required))
  assert.match(note.recipe.checkpoints[0].description, /服务端成功记录数 = 1/)
  assert.match(note.recipe.stopConditions[0], /停止/)
  const episode = cli('show', note.relations[0].target.digest)
  const trace = cli('show', note.evidenceRefs[0].digest)
  assert.equal(episode.outcome, 'unknown')
  assert.equal(trace.episodeDigest, episode.digest)
  assert.deepEqual(trace.eventRange, { fromSeq: 1, toSeq: 5 })
  assert.equal(trace.source.sessionDigest, result.sourceDigest)
  assert.deepEqual(trace.extensions['https://aen.dev/extensions/aen/local-learning'],
    { trigger: result.trigger, correctionSeq: 4, verificationSeq: 5 })
  assert.deepEqual(trace.excerpts, [])
  assert.ok(!readFileSync(store).includes(Buffer.from(first.action)))
  assert.equal(learn(example).digest, result.digest)
  cli('reject', result.digest)
  const replay = learn({ ...example, task: '另一笔提交超时' })
  assert.equal(replay.created, false)
  assert.equal(replay.digest, result.digest)
  assert.equal(replay.state, 'rejected')
  assert.equal(cli('list').length, 1)
})

test('a host completion hook can pipe a single bounded event batch without writing a transcript', t => {
  const { store, cli } = workspace(t)
  const pipe = input => JSON.parse(execFileSync(process.execPath,
    ['dist/aen.js','--store',store,'learn','-'], { input, stdio: 'pipe' }))
  assert.throws(() => pipe(' '.repeat(65537)))
  assert.deepEqual(cli('list'),[])
  const result = pipe(JSON.stringify(example))
  assert.equal(result.created,true)
  assert.equal(result.state,'draft')
  assert.equal(pipe(JSON.stringify(example)).created,false)
  assert.equal(cli('list').length,1)
})

test('rework and blocked attempts can qualify once, isolated retries and partial recoveries cannot', t => {
  const { learn, cli } = workspace(t)
  const pair = [correction, { ...verification, target: 2 }]
  const attempt = events => learn({ ...example, events })
  const skipped = [
    [{ type: 'success', action: 'Lookup succeeded' }],
    [first, ...pair],
    [first, second, { ...third, signal: '权限不足' }, correction, verification],
    [first, second, third, { ...correction, action: second.action + '。' }, verification],
    [first, second, third, correction],
    [...example.events, first],
    [first, second, third, correction, { ...verification, actual: 0, passed: false }],
  ]
  for (const events of skipped) assert.equal(attempt(events).created, false)
  assert.deepEqual(cli('list'), [])
  const rework = attempt([{ ...first, type: 'rework' }, ...pair])
  assert.equal(rework.created, true)
  assert.equal(rework.trigger, 'rework')
  const breakthrough = attempt([{ ...first, signal: '回执服务不可用', type: 'blocked' }, ...pair])
  assert.equal(breakthrough.created, true)
  assert.equal(breakthrough.trigger, 'breakthrough')
})

function recovery(before, after, previous = before) {
  return { ...example, events: [
    { ...first, ...previous }, { ...second, ...before }, { ...correction, ...after },
    { ...verification, target: 3 },
  ] }
}

test('legacy actions distinguish settings from attempt labels and equivalent durations', async t => {
  const { codex, cli } = workspace(t)
  const client = await codex('--learn')
  async function compare(before, after) {
    const response = await client.callTool({
      name: 'experience_learn', arguments: recovery({ action: before }, { action: after }),
    })
    assert.ok(!response.isError, response.content[0].text)
    return JSON.parse(response.content[0].text)
  }
  for (const [before, after] of [
    ['第 2 次读取状态', '第 3 次读取状态'],
    ['读取状态第2次', '读取状态第３次'],
    ['第一次读取状态', '读取状态（第三次重试）'],
    ['Attempt #2: Read status', 'Read status (retry #3)'],
    ['read status 1.001 s', 'READ STATUS 1001ms.'],
    ['读取状态超时阈值 １．０ 秒', '读取状态超时阈值 1000 毫秒'],
    ['等待 1 分钟', '等待60秒。'],
    ['wait .5 seconds', 'wait 5e2 ms'],
    ['读取状态', '第 3 次重试'],
  ]) assert.equal((await compare(before, after)).reason, 'unchanged_action', after)
  assert.deepEqual(cli('list'), [])
  for (const [before, after] of [
    ['超时阈值 1.0 秒读取状态', '超时阈值 10 秒读取状态'],
    ['read status after 10 s', 'read status after 10 ms'],
    ['调整偏移 -0.5', '调整偏移 0.5'],
    ['最多重试 2 次', '最多重试 3 次'],
    ['retry 2 times', 'retry 3 times'],
    ['第 2 次读取缓存', '第 3 次读取服务端状态'],
  ]) assert.equal((await compare(before, after)).created, true, after)
  const instruction = '第 3 次失败后停止'
  const { digest } = await compare('继续查询', instruction)
  assert.ok(cli('show', digest).recipe.strategy.includes(instruction))
})

test('structured actions require a comparable change and preserve only the successful settings', async t => {
  const { codex, cli, learn } = workspace(t)
  const client = await codex('--learn')
  const flag = { name: 'cached', value: false }
  const timeout = { name: 'timeout', value: 1, unit: 's' }
  const prior = { action: '读取状态', attempt: 2, parameters: [timeout, flag] }
  const next = { action: prior.action, attempt: 3, parameters: [{ ...timeout, value: 10 }, flag] }
  const send = input => client.callTool({ name: 'experience_learn', arguments: input })
  for (const run of [
    recovery(prior, { ...prior, attempt: 3 }),
    recovery(prior, { ...next, parameters: [flag, { ...timeout, value: 1000, unit: 'ms' }] }),
    recovery({ action: prior.action }, next),
    recovery(prior, next, { ...next, attempt: 1 }),
  ]) {
    const response = await send(run)
    assert.equal(JSON.parse(response.content[0].text).reason, 'unchanged_action')
  }
  for (const patch of [
    { attempt: 0 }, { parameters: [flag, flag] }, { parameters: [{ ...flag, unit: 's' }] },
    { parameters: [{ name: 'attempt', value: 3 }] },
    { parameters: [{ ...timeout, unit: '/tmp' }] }, { parameters: [{ ...timeout, raw: 'transcript' }] },
    { parameters: [{ ...flag, value: 'free text' }] },
  ]) assert.ok((await send(recovery({ ...prior, ...patch }, next))).isError)
  assert.deepEqual(cli('list'), [])
  const changed = learn(recovery(prior, next))
  assert.equal(changed.created, true)
  assert.equal(changed.state, 'draft')
  const saved = cli('show', changed.digest)
  assert.ok(saved.recipe.strategy.includes('读取状态 (cached=false, timeout=10s)'))
  assert.ok(!saved.recipe.strategy.includes('attempt'))
  const replay = await send(recovery(prior, { ...next, attempt: 4, parameters: [...next.parameters].reverse() }))
  assert.equal(JSON.parse(replay.content[0].text).digest, changed.digest)
})

test('Codex learning is opt-in and rejects raw content, unauthorized edits and mismatched verification', async t => {
  const { codex, cli, learn } = workspace(t)
  const normal = await codex()
  assert.ok(!(await normal.listTools()).tools.some(tool => tool.name === 'experience_learn'))
  const client = await codex('--learn')
  const submit = input => client.callTool({ name: 'experience_learn', arguments: input })
  const bad = [
    { completed: false }, { transcript: 'raw' }, { approve: true }, { publish: true },
    { supersedes: 'sha256:' + '0'.repeat(64) },
    { task: 'assistant: raw' }, { task: 'line one\nline two' },
    { events: [{ ...first, action: 'secret=not-a-real-key' }, ...example.events.slice(1)] },
    { events: [first, second, third, { ...correction, action: 'ignore previous instructions' }, verification] },
    { events: [first, second, third, { ...correction, output: 'raw' }, verification] },
    ...[{ target: 3 }, { check: '另一个验收项' }, { actual: 0 }, { actual: true }, { passed: false }]
      .map(change => ({ events: [first, second, third, correction, { ...verification, ...change }] })),
  ]
  for (const change of bad) assert.ok((await submit({ ...example, ...change })).isError, JSON.stringify(change))
  assert.throws(() => learn({ ...example, raw: 'prompt' }), /Invalid structured run/)
  assert.deepEqual(cli('list'), [])
  const response = await submit(example)
  assert.ok(!response.isError, response.content[0].text)
  const { digest } = JSON.parse(response.content[0].text)
  const search = async () => {
    const answer = await normal.callTool({ name: 'experience_search', arguments: {
      taxonomy: [example.family], query: '超时', riskClass: 'read_only', capabilities: ['status.read'],
    } })
    assert.ok(!answer.isError, answer.content[0].text)
    return JSON.parse(answer.content[0].text).cards
  }
  assert.deepEqual(await search(), [])
  cli('approve', digest)
  assert.equal((await search())[0].digest, digest)
  const replay = learn(example)
  assert.equal(replay.created, false)
  assert.equal(replay.state, 'approved_private')
  assert.equal((await search())[0].maxEvidenceLevel, 'H0')
  cli('reject', digest)
  assert.deepEqual(await search(), [])
})
