import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

async function withHub(respond, run) {
  const dir = mkdtempSync(join(tmpdir(), 'aen-hub-routing-'))
  const store = join(dir, 'store.sqlite')
  const requests = []
  const hub = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    requests.push({ method: req.method, url: req.url, headers: req.headers, body })
    const [status, data] = respond(req.url)
    res.writeHead(status, { 'content-type': 'application/json', connection: 'close' })
    res.end(JSON.stringify(data))
  })
  const client = new Client({ name: 'aen-hub-routing', version: '0.1' })
  try {
    hub.listen(0, '127.0.0.1')
    await once(hub, 'listening')
    const url = 'http://127.0.0.1:' + hub.address().port
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: ['dist/mcp.js', '--store', store, '--hub', url],
    }))
    await run({ client, dir, store, requests })
  } finally {
    await client.close()
    await new Promise(resolve => hub.close(resolve))
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}

const uri = ({ experienceId, revision }) =>
  'aexp://experiences/' + encodeURIComponent(experienceId) + '/revisions/' + revision + '/card'

test('MCP --hub searches locally first and only sends an explicit intent with public scope', async () => {
  await withHub(() => [200, { cards: [] }], async ({ client, store, requests }) => {
    const cli = (...args) => JSON.parse(execFileSync(process.execPath,
      ['dist/aen.js', '--store', store, ...args], { stdio: 'pipe' }))
    const { digest } = cli('draft', 'examples/note.json')
    cli('approve', digest)
    const scope = { taxonomy: ['software-engineering'], riskClass: 'reversible_write' }
    async function search(args) {
      const response = await client.callTool({ name: 'experience_search', arguments: { ...scope, ...args } })
      assert.ok(!response.isError, response.content[0].text)
      return JSON.parse(response.content[0].text)
    }

    const hit = await search({ query: 'range checks', abstractIntent: 'boundary tests' })
    assert.equal(hit.route, 'local')
    assert.deepEqual(hit.cards.map(c => c.digest), [digest])
    const read = await client.readResource({ uri: uri(hit.cards[0]) })
    assert.equal(JSON.parse(read.contents[0].text).experienceRef.digest, digest)

    const query = 'unmatched localmarker'
    const miss = await search({ query })
    assert.equal(miss.route, 'local')
    assert.deepEqual(miss.cards, [])
    assert.equal((await search({ query, abstractIntent: 'https://example.org/private/repo' })).route,'blocked')
    assert.deepEqual(requests, [])

    const abstractIntent = 'memory leak'
    const result = await search({
      query, abstractIntent, maxCards: 2,
      constraints: ['localconstraint'], acceptanceTraits: ['localacceptance'],
      modelProvider: 'localprovider', modelId: 'localmodel',
      harnessConfigurationDigest: 'sha256:' + 'a'.repeat(64),
      harnessManifestDigest: 'sha256:' + 'b'.repeat(64),
    })
    assert.equal(result.route, 'hub')
    assert.equal(requests.length, 1)
    const [sent] = requests
    assert.equal(sent.method, 'POST')
    assert.equal(sent.url, '/v1/search')
    assert.deepEqual(JSON.parse(sent.body), {
      query: abstractIntent, task: scope, policy: { visibility: ['public'], maxRiskClass: scope.riskClass },
      responseBudget: { maxCards: 2 }, limit: 2,
    })
    assert.doesNotMatch(JSON.stringify(sent.headers), /local(marker|constraint|acceptance|provider|model)|sha256:/)
  })
})

async function cachePublicRevision(dir, store) {
  const bundle = join(dir, 'fixture.cjs')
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
    ...base, experienceId: 'urn:aen:example:cached', title: 'Cached example',
    governance: { ...base.governance, visibility: 'public' },
  })
  const db = new LocalEvidenceStore(store)
  try {
    db.putBatch({ objects: [{ object: item }] })
    const [card] = searchLocalExperiences(db, { query: item.title }).cards
    return { item, card }
  } finally { db.close() }
}

test('MCP --hub can serve an exact cache on 503 but respects a 410 at either read stage', async () => {
  let fixture
  let status = 503
  let resolveOk = false
  await withHub(url => {
    if (url === '/v1/search') return [200, { cards: [fixture.card, fixture.card] }]
    return resolveOk && !url.includes('?') ? [200, fixture.item] : [status, {}]
  }, async ({ client, dir, store, requests }) => {
    fixture = await cachePublicRevision(dir, store)
    const { item: cached } = fixture
    const search = await client.callTool({ name: 'experience_search', arguments: {
      abstractIntent: cached.title, taxonomy: cached.task.taxonomy, riskClass: cached.task.riskClass,
    } })
    assert.ok(!search.isError, search.content[0].text)
    const result = JSON.parse(search.content[0].text)
    assert.equal(result.route, 'hub')
    assert.deepEqual(result.cards.map(c => c.digest), [cached.digest])
    assert.deepEqual(requests.map(r => r.url), ['/v1/search'])

    const read = () => client.readResource({ uri: uri(cached) })
    const local = JSON.parse((await read()).contents[0].text)
    assert.equal(local.experienceRef.digest, cached.digest)
    assert.equal(local._meta.source, 'local')

    status = 410
    requests.length = 0
    await assert.rejects(read, /410/)
    const path = '/v1/experiences/' + encodeURIComponent(cached.experienceId) + '/revisions/1'
    assert.deepEqual(requests.map(r => r.url), [path])

    resolveOk = true
    requests.length = 0
    await assert.rejects(read, /410/)
    assert.deepEqual(requests.map(r => r.url), [
      path, path + '?digest=' + encodeURIComponent(cached.digest) + '&include=card',
    ])
    status = 503
    await assert.rejects(read, /410/)
  })
})
