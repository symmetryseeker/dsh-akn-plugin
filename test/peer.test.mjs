import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { createContextPlan, createTaskCapsule, injectContextPlan } from '../dist/client.js'

const task = { taxonomy: ['software-engineering'], query: '提交超时', riskClass: 'read_only',
  capabilities: ['status.read'], maxCards: 1 }
const run = JSON.parse(readFileSync('examples/learning.json','utf8'))
const resource = (ref, section) => 'aexp://experiences/' + encodeURIComponent(ref.experienceId) +
  '/revisions/' + ref.revision + '/' + section

async function call(client, name, args) {
  const result = await client.callTool({ name, arguments: args })
  assert.equal(result.isError ?? false, false, result.content[0].text)
  return JSON.parse(result.content[0].text)
}

async function pair(t) {
  const dir = mkdtempSync(join(tmpdir(), 'aen-peer-'))
  const db = name => join(dir, name + '.sqlite')
  const invite = join(dir, 'invite.json')
  function cli(name, ...args) {
    return JSON.parse(execFileSync(process.execPath, ['dist/aen.js','--store',db(name),...args],
      {encoding:'utf8',stdio:['ignore','pipe','pipe']}))
  }
  const a = (...args) => cli('author', ...args)
  const b = (...args) => cli('receiver', ...args)
  const clients = []
  let server
  async function stop() {
    if (server?.exitCode === null && !server.signalCode) {
      const exited = once(server, 'exit')
      server.kill('SIGTERM')
      await exited
    }
  }
  t.after(async () => {
    await Promise.all(clients.map(client => client.close()))
    await stop()
    rmSync(dir,{recursive:true,force:true,maxRetries:5})
  })
  async function connect(name, ...args) {
    const client = new Client({name,version:'0.1'})
    clients.push(client)
    await client.connect(new StdioClientTransport({
      command: process.execPath,args:['dist/codex.js','--store',db(name),...args],stderr:'pipe',
    }))
    return client
  }
  const author = await connect('author','--learn')
  const { digest } = await call(author, 'experience_learn', run)
  const receiver = await connect('receiver','--peer', invite)
  const search = (args={}) => call(receiver, 'experience_search', { ...task, allowPeer:true, ...args })
  const read = async (ref, key='recipe') =>
    JSON.parse((await receiver.readResource({uri:resource(ref,key)})).contents[0].text)
  async function start(selected = digest) {
    server = spawn(process.execPath,['dist/aen.js','--store',db('author'),'share',selected,'--consent','--invite',invite],
      { stdio: ['ignore','pipe','pipe'] })
    const first = await Promise.race([
      once(server.stdout, 'data').then(([data]) => JSON.parse(data.toString())),
      once(server,'exit').then(() => ({ready:false})),
    ])
    assert.equal(first.ready,true)
    assert.ok(!('token' in first))
    if (process.platform !== 'win32') assert.equal(statSync(invite).mode & 0o777, 0o600)
    return first.projection
  }
  return { a,b,author,receiver,search,read,start,stop,digest,invite,connect,db }
}

test('one-hop recovery from a reviewed draft needs two permissions, confirmed capability and an actual host receipt', async t => {
  const { a,b,author,receiver,search,read,start,stop,digest,invite,connect,db } = await pair(t)
  assert.throws(() => a('share',digest,'--consent','--invite',invite))
  assert.equal(existsSync(invite),false)
  a('approve',digest)
  const {preview,shared} = a('share',digest)
  assert.equal(shared,false)
  assert.deepEqual(Object.keys(preview).sort(),['avoid','checks','conditions','family','requiredCapabilities','riskClass','strategy','title'])
  assert.throws(() => a('share',digest,'--invite',invite))
  assert.equal(existsSync(invite),false)
  const ref = await start()
  assert.notEqual(ref.digest,digest)
  assert.deepEqual((await search({allowPeer:false})).cards,[])
  assert.equal((await search({capabilities:[]})).cards.length,0)
  assert.equal((await search({taxonomy:['other']})).cards.length,0)
  await assert.rejects(read(ref))
  const {cards,decisions,route} = await search()
  assert.equal(route,'peer')
  assert.equal(cards[0].digest,ref.digest)
  assert.equal(decisions[0].decision,'verify')
  assert.equal(cards[0].maxEvidenceLevel,'H0')
  assert.deepEqual((await search({capabilities:[]})).cards,[])
  await assert.rejects(read(ref))
  assert.equal((await search()).cards[0].digest,ref.digest)
  assert.equal(a('outcomes',digest).peerFeedback,0)
  assert.deepEqual(b('list'),[])
  await assert.rejects(read(ref,'evidence'))
  const section = await read(ref)
  assert.equal(section._meta.source,'peer')
  assert.ok(section.content.checkpoints[0].required)
  assert.equal(b('outcomes').adopted,0)
  assert.ok((await receiver.callTool({name:'experience_feedback',arguments:{...ref,decision:'adopted'}})).isError)

  // Deterministic test host. A timeout hides a successful commit. Blind retry
  // adds a second record. Check the original status when the host has the
  // capability and the reviewed recipe contains the expected safeguard.
  const initial = ['accepted']
  const acceptedOnce = records => records.length === run.check.expected
  const before = acceptedOnce([...initial,'accepted'])
  let after
  const capsule = createTaskCapsule({
    taxonomy:task.taxonomy,riskClass:task.riskClass,abstractIntent:task.query,
    constraints:[],acceptanceTraits:[],omittedSensitiveFields:['rawPrompt'],
  })
  const plan = createContextPlan(capsule,cards,{maxExperiences:1,estimatedMaxTokens:4096})
  const [receipt] = await injectContextPlan({
    plan, source:{ async read(ref, keys) {
      const sections = {}
      for (const key of keys) sections[key] = (await read(ref,key)).content
      return {experienceRef:ref,sections}
    } },
    async inject([{sections:{recipe}}]) {
      const canCheck = recipe.preconditions.some(c => c.checkId === 'requires-status.read') &&
        task.capabilities.includes('status.read') && recipe.strategy.includes('查询服务端状态') &&
        recipe.checkpoints.some(c => c.required && c.description.includes(run.check.name))
      after = acceptedOnce(canCheck && initial.includes('accepted') ? initial : [...initial,'accepted'])
      return {injectedSections:['recipe']}
    }, record() {},
  })
  assert.deepEqual([before,after],[false,true])
  const measurement = {runId:randomUUID(),before,after,extraCost:2,rolledBack:false}
  const ack = await call(receiver,'experience_feedback',{
    ...ref,decision:'adopted',outcome:'helpful',injectionObservation:receipt,measurement,shareOutcome:true,
  })
  assert.equal(ack.delivery,'peer')
  assert.equal(ack.changesEvidenceLevel,false)
  const report = b('outcomes',ref.digest)
  assert.equal(report.adoptedWithInjection,1)
  assert.equal(report.summary.corrected,1)
  assert.equal(report.summary.observedCost,2)
  assert.equal(a('outcomes',digest).peerHelpful,1)
  assert.equal(a('outcomes',digest).measuredRuns,0)
  assert.equal(a('show',digest).claims[0].evidenceLevel,'H0')
  assert.deepEqual(b('list'),[])
  // Redelivery creates a fresh MCP timestamp, but cannot send another peer signal.
  const repeated = await call(receiver,'experience_feedback',{
    ...ref,decision:'adopted',outcome:'helpful',injectionObservation:receipt,measurement,shareOutcome:true,
  })
  assert.equal(repeated.feedbackDigest,ack.feedbackDigest)
  assert.equal(repeated.duplicate,true)
  await receiver.close()
  // An upgraded v5 receiver retains its verified injection but has no new read fingerprint.
  const legacy = new DatabaseSync(db('receiver'))
  try {
    legacy.exec('DROP TABLE local_peer_reads; DROP INDEX feedback_peer_strategy_idx; PRAGMA user_version = 5')
  } finally { legacy.close() }
  const offline = await connect('receiver')
  const correction = { ...ref, decision:'rolled_back', outcome:'harmful',
    measurement:{runId:measurement.runId,after:false} }
  const rollback = await call(offline,'experience_feedback',correction)
  assert.equal(rollback.delivery,'local')
  assert.notEqual(rollback.feedbackDigest,ack.feedbackDigest)
  const retry = await call(offline,'experience_feedback',correction)
  assert.equal(retry.feedbackDigest,rollback.feedbackDigest)
  assert.equal(retry.duplicate,true)
  const final = b('outcomes',ref.digest)
  assert.equal(final.feedback,2)
  assert.equal(final.rolledBack,1)
  assert.equal(final.injected,1)
  assert.equal(final.initialSummary.corrected,1)
  assert.equal(final.summary.corrected,0)
  assert.equal(final.summary.unchangedFail,1)
  assert.equal(final.summary.rollbacks,1)
  assert.equal(final.summary.observedCost,2)
  assert.equal(final.measuredRuns,1)
  assert.equal(final.duplicateRuns,0)
  const reopened = await connect('receiver','--peer',invite)
  assert.equal(a('outcomes',digest).peerFeedback,1)
  const searchAgain = () => call(reopened,'experience_search',{ ...task,allowPeer:true })
  assert.equal((await searchAgain()).route,'blocked')
  await assert.rejects(reopened.readResource({uri:resource(ref,'recipe')}))
  await stop()
  const { conditions, checks, ...same } = preview
  const edited = await call(author,'experience_draft',{...same,title:'提交超时后查询状态'})
  a('approve',edited.digest)
  const revised = await start(edited.digest)
  assert.notEqual(revised.digest,ref.digest)
  assert.equal((await searchAgain()).route,'blocked')
})

test('a rejected, replaced, expired or offline grant cannot serve cached lessons, and local matches stay available', async t => {
  const { a,b,receiver,search,read,start,stop,digest,invite } = await pair(t)
  a('approve',digest)
  const ref = await start()
  const grant = readFileSync(invite,'utf8')
  const update = fields => writeFileSync(invite,JSON.stringify({...JSON.parse(grant),...fields}))
  update({token:'0'.repeat(64)})
  assert.deepEqual((await search()).cards,[])
  update({expires:1})
  assert.equal((await search()).route,'withdrawn')
  update({digest:'sha256:'+'0'.repeat(64)})
  assert.equal((await search()).route,'blocked')
  update({})
  assert.equal((await search()).cards[0].digest,ref.digest)
  await read(ref)
  a('reject',digest)
  assert.equal((await search()).route,'withdrawn')
  await assert.rejects(read(ref))
  a('approve',digest)
  assert.deepEqual((await search()).cards,[])
  await stop()
  assert.equal(existsSync(invite),false)
  assert.equal((await search()).route,'unavailable')
  await assert.rejects(read(ref))
  const ack = await call(receiver,'experience_feedback',{
    ...ref,decision:'viewed',outcome:'neutral',shareOutcome:true,
  })
  assert.equal(ack.delivery,'unavailable')
  assert.equal(b('outcomes').feedback,1)
  const {digest:local} = b('draft','examples/timeout.json')
  b('approve',local)
  assert.equal((await search()).route,'local')
  assert.equal((await search()).cards[0].digest,local)
})

test('a past peer read permits only exact local adverse follow-up, without granting access', async t => {
  const { a,b,digest,receiver,search,read,start,stop,connect,invite,db } = await pair(t)
  a('approve',digest)
  const ref = await start()
  await search()
  const other = await connect('receiver','--peer',invite)
  const rollback = { ...ref,decision:'rolled_back',outcome:'harmful' }
  const denied = async args => assert.equal((await other.callTool({
    name:'experience_feedback',arguments:{...rollback,...args},
  })).isError,true)
  await denied({}) // A search hit alone leaves no persisted receipt.
  await read(ref)
  await receiver.close()
  await denied({revision:2})
  await denied({experienceId:ref.experienceId+'-forged'})
  await denied({digest:'sha256:'+'0'.repeat(64)})
  await denied({decision:'viewed',outcome:'helpful'})
  await denied({shareOutcome:true})
  await assert.rejects(other.readResource({uri:resource(ref,'recipe')}))
  assert.equal(a('outcomes').peerFeedback,0)
  assert.equal(b('outcomes').feedback,0)
  const sqlite = new DatabaseSync(db('receiver'),{readOnly:true})
  try {
    const rows = sqlite.prepare('SELECT * FROM local_peer_reads').all()
    assert.equal(rows.length,1)
    assert.deepEqual(Object.keys(rows[0]),['ref_hash'])
    assert.match(rows[0].ref_hash,/^sha256:[a-f0-9]{64}$/)
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM objects').get().n,0)
  } finally { sqlite.close() }
  await stop()
  const local = await connect('receiver')
  assert.equal((await call(local,'experience_feedback',rollback)).delivery,'local')
  assert.equal(b('outcomes').rolledBack,1)
  assert.equal(b('outcomes').measuredRuns,0)
  await assert.rejects(local.readResource({uri:resource(ref,'recipe')}))
})
