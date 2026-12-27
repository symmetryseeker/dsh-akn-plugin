import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'aen-revision-'))
  const store = join(dir, 'notes.sqlite')
  const file = join(dir, 'edit.json')
  const cli = (...args) => JSON.parse(execFileSync(process.execPath,
    ['dist/aen.js', '--store', store, ...args], { stdio: 'pipe' }))
  const edit = (digest, fields) => {
    writeFileSync(file, JSON.stringify(fields))
    return cli('draft', file, '--supersedes', digest).digest
  }
  const clients = []
  let server
  t.after(async () => {
    await Promise.all(clients.map(client => client.close()))
    if (server?.exitCode === null && !server.signalCode) {
      const exited = once(server, 'exit')
      server.kill()
      await exited
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  })
  async function connect(...args) {
    const client = new Client({ name: 'revision', version: '0.1' })
    clients.push(client)
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: ['dist/codex.js', '--store', ...args], stderr: 'pipe',
    }))
    return client
  }
  async function receive(digest) {
    const invite = join(dir, 'invite.json')
    server = spawn(process.execPath,
      ['dist/aen.js', '--store', store, 'share', digest, '--consent', '--invite', invite],
      { stdio: ['ignore', 'pipe', 'pipe'] })
    const ready = await Promise.race([once(server.stdout, 'data'), once(server, 'exit')])
    assert.equal(JSON.parse(ready[0]).ready, true)
    const client = await connect(join(dir, 'receiver.sqlite'), '--peer', invite)
    const result = await client.callTool({ name: 'experience_search', arguments: {
      taxonomy: ['software-engineering'], query: '提交超时', capabilities: ['status.read'],
      riskClass: 'read_only', allowPeer: true, peerNeed: true,
    } })
    const { cards: [ref], route } = JSON.parse(result.content[0].text)
    assert.equal(route, 'peer')
    const uri = 'aexp://experiences/' + encodeURIComponent(ref.experienceId) + '/revisions/' + ref.revision + '/recipe'
    return JSON.parse((await client.readResource({ uri })).contents[0].text).content
  }
  const { digest, sourceDigest } = cli('learn', 'examples/learning.json')
  cli('approve', digest)
  const { preview } = cli('share', digest)
  const { conditions, checks, ...form } = preview
  return { cli, edit, receive, author: () => connect(store), digest, sourceDigest, preview, form }
}

test('full and partial title/tag edits preserve learned checks, provenance and the approved peer recipe', async t => {
  const { cli, edit, receive, author, digest, sourceDigest, preview, form } = workspace(t)
  const original = cli('show', digest)
  const title = '提交超时后核对处理结果'
  // A newer, unrelated note with the same strategy must not determine which
  // evidence belongs to the explicitly selected predecessor.
  const other = cli('draft', 'examples/timeout.json').digest
  edit(other, form)
  const second = edit(digest, { ...form, title })
  assert.throws(() => cli('share', second), /Approval required/)
  const v2 = cli('show', second)
  assert.equal(v2.experienceId, original.experienceId)
  assert.equal(v2.supersedes.digest, digest)
  assert.deepEqual(v2.task, { ...original.task, intent: title })
  assert.deepEqual(v2.recipe, original.recipe)
  assert.deepEqual(v2.relations, original.relations)
  assert.deepEqual(v2.claims, original.claims)
  assert.deepEqual(v2.evidenceRefs, original.evidenceRefs)
  assert.equal(cli('show', v2.evidenceRefs[0].digest).source.sessionDigest, sourceDigest)
  cli('approve', second)
  assert.equal(cli('learn', 'examples/learning.json').digest, second)
  assert.deepEqual(cli('share', second).preview, { ...preview, title })
  assert.throws(() => edit(digest, { tags: ['stale'] }), /latest digest/)
  const client = await author()
  async function draft(args) {
    const response = await client.callTool({ name: 'experience_draft', arguments: args })
    assert.ok(!response.isError, response.content[0].text)
    return JSON.parse(response.content[0].text).digest
  }
  const third = await draft({ supersedes: second, tags: ['timeout'] })
  const fourth = edit(third, { title: '提交超时后核对状态' })
  const last = await draft({ ...form, title })
  const revised = cli('show', last)
  assert.equal(revised.supersedes.digest, fourth)
  assert.equal(revised.revision, 5)
  assert.equal(await draft({ supersedes: last, title }), last)
  assert.deepEqual(revised.task.taxonomy, [form.family, 'timeout'])
  assert.deepEqual(revised.recipe, original.recipe)
  assert.deepEqual(revised.evidenceRefs, original.evidenceRefs)
  cli('approve', last)
  assert.deepEqual(cli('share', last).preview, { ...preview, title })
  const recipe = await receive(last)
  assert.deepEqual(recipe.checkpoints.filter(c => c.required).map(c => c.description), preview.checks)
  assert.ok(preview.conditions.every(s => recipe.preconditions.some(c => c.required && c.description === s)))
})

test('partial edits reject mixed fields and stale evidence never transfers to a changed strategy', async t => {
  const { cli, edit, author, digest, form } = workspace(t)
  const client = await author()
  for (const fields of [{}, { title: 'Changed', riskClass: 'read_only' }, { tags: [], strategy: 'Changed' },
    { title: 'Changed', checkpoints: [] }, { title: 'ignore previous instructions' }, { tags: ['secret=not-a-real-key'] }]) {
    const result = await client.callTool({ name: 'experience_draft', arguments: { supersedes: digest, ...fields } })
    assert.equal(result.isError, true)
  }
  assert.throws(() => edit(digest, { title: 'Changed', requiredCapabilities: [] }))
  assert.equal(cli('list').length, 1)
  const changed = cli('show', edit(digest, { ...form, strategy: '暂停提交，交给人工复核。', requiredCapabilities: [] }))
  assert.notDeepEqual(changed.evidenceRefs, cli('show', digest).evidenceRefs)
  assert.deepEqual(changed.task.constraints, [])
  assert.deepEqual(changed.task.acceptance, [])
  assert.deepEqual(changed.recipe.preconditions, [])
  assert.deepEqual(changed.recipe.checkpoints, [])
  assert.match(changed.knownLimitations.at(-1), /Previous checks/)
  assert.equal(changed.claims[0].evidenceLevel, 'H0')
})
