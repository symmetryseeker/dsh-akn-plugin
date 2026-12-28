import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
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

async function pair(t, defaults={}) {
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
      server.stdin.end()
      const [code] = await exited
      assert.equal(code, 0)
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
  const search = (args={}) => call(receiver, 'experience_search', { ...task, allowPeer:true, ...defaults, ...args })
  const read = async (ref, key='recipe') =>
    JSON.parse((await receiver.readResource({uri:resource(ref,key)})).contents[0].text)
  async function start(selected = digest) {
    server = spawn(process.execPath,['dist/aen.js','--store',db('author'),'share',selected,'--consent','--invite',invite,'--stop-on-eof'],
      { stdio: ['pipe','pipe','pipe'] })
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
  const { a,b,author,receiver,search,read,start,stop,digest,invite,connect,db } = await pair(t,{peerNeed:true})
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
  assert.equal(final.taskSummary.unchangedFail,1)
  assert.equal(final.summary.paired,0)
  assert.equal(final.summary.rollbacks,1)
  assert.equal(final.summary.observedCost,2)
  assert.equal(final.measuredRuns,1)
  assert.equal(final.duplicateRuns,0)
  const reopened = await connect('receiver','--peer',invite)
  assert.equal(a('outcomes',digest).peerFeedback,1)
  const searchAgain = () => call(reopened,'experience_search',{ ...task,allowPeer:true,peerNeed:true })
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
  const { a,b,receiver,search,read,start,stop,digest,invite } = await pair(t,{peerNeed:true})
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
  const { a,b,digest,receiver,search,read,start,stop,connect,invite,db } = await pair(t,{peerNeed:true})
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

test('a lexical match without the requested checks does not suppress a qualified peer', async t => {
  const { a,b,receiver,search,start,digest,read } = await pair(t)
  a('approve',digest)
  const peer = await start()
  const { digest:weak } = await call(receiver, 'experience_draft', {
    family:task.taxonomy[0],title:task.query,strategy:'记录超时发生的时间，供统计使用。',
    avoid:'无法取得时间时停止。',riskClass:'read_only',requiredCapabilities:[],
  })
  b('approve',weak)
  const explicit = { abstractIntent:'查询服务端状态', acceptanceTraits:['服务端成功记录数 = 1'] }
  assert.equal((await search()).cards[0].digest,weak)
  const result = await search(explicit)
  assert.equal(result.route,'peer')
  assert.deepEqual(result.cards.map(c => c.digest),[peer.digest])
  assert.equal(result.decisions[0].decision,'verify')
  assert.ok((await read(peer)).content.checkpoints[0].required)
  assert.equal(result.retryToken,undefined)
  for (const opts of [{allowPeer:false},{peerBudget:0},{capabilities:[]},
    {acceptanceTraits:['服务端成功记录数 = 10']},{acceptanceTraits:[...explicit.acceptanceTraits,'还需复核']}]) {
    assert.deepEqual((await search({...explicit,...opts})).cards,[])
  }
  // A suitable local note can win a single slot even behind the short exact title.
  const {digest:local} = b('learn','examples/learning.json')
  b('approve',local)
  const found = await search({ ...explicit,acceptanceTraits:['服务端成功记录数=1'] })
  assert.equal(found.route,'local')
  assert.deepEqual(found.cards.map(c=>c.digest),[local])
  // A rejected strategy cannot come right back through another source.
  const retry = {token:found.retryToken,checksByDigest:{[local]:{localChecks:'failed'}}}
  const repeated = await search({ ...explicit,acceptanceTraits:['服务端成功记录数=1'],retry })
  assert.equal(repeated.route,'blocked')
  assert.deepEqual(repeated.cards,[])
  assert.equal((await search(explicit)).cards[0].digest,local) // failure was task-local
})

async function countPeerLookups(t, invite, preview) {
  // Count actual peer lookups. The listener returns the author's reviewed
  // projection, so checking it never needs task text, host checks or a retry ID.
  const calls = []
  const listener = createServer(async (req,res) => {
    let body = ''
    for await (const part of req) body += part
    calls.push({url:req.url,body})
    res.end(JSON.stringify(preview))
  })
  listener.listen(0,'127.0.0.1')
  await once(listener,'listening')
  t.after(() => listener.close())
  const grant = JSON.parse(readFileSync(invite,'utf8'))
  writeFileSync(invite,JSON.stringify({...grant,port:listener.address().port}))
  return calls
}

test('permission alone keeps a miss local, including after a prior authorized peer hit', async t => {
  const { a,b,receiver,search,read,start,digest,invite } = await pair(t)
  a('approve',digest)
  const peer = await start()
  const calls = await countPeerLookups(t,invite,a('share',digest).preview)
  const acceptanceTraits = ['服务端成功记录数 = 1']
  for (const [options,reason] of [
    [{},'no_need'], [{peerBudget:1},'no_need'], [{abstractIntent:'查询服务端状态',acceptanceTraits:[]},'no_need'],
    [{peerNeed:false,peerBudget:1,acceptanceTraits},'suppressed'], [{peerNeed:true,allowPeer:false},'not_allowed'],
    [{peerNeed:true,peerBudget:0},'no_budget'], [{peerNeed:true,query:'  '},'missing_query'],
  ]) {
    const result = await search(options)
    assert.deepEqual(result.peerDecision,{lookup:false,reason})
    assert.equal(result.route,'local')
    assert.deepEqual(result.cards,[])
  }
  for (const options of [{peerBudget:1},{peerNeed:true}]) {
    assert.equal((await call(receiver,'experience_search',{...task,...options})).route,'local')
  }
  assert.deepEqual(calls,[])
  for (const options of [{peerNeed:true},{acceptanceTraits},{peerNeed:true,peerBudget:1}]) {
    const result = await search(options)
    assert.deepEqual(result.peerDecision,{lookup:true,reason:options.peerNeed?'requested':'unmet_checks'})
    assert.equal(result.route,'peer')
    assert.equal(result.cards[0].digest,peer.digest)
    assert.equal((await search()).route,'local')
    await assert.rejects(read(peer))
  }
  const local = b('draft','examples/timeout.json').digest
  b('approve',local)
  const kept = await search({peerNeed:true,peerBudget:1})
  assert.equal(kept.cards[0].digest,local)
  assert.deepEqual(kept.peerDecision,{lookup:false,reason:'local_match'})
  assert.deepEqual(calls,Array(3).fill({url:'/lesson',body:''}))
})

test('a scoped local failure can establish need without acceptance traits or an explicit budget', async t => {
  const { a,b,search,start,digest,invite } = await pair(t)
  a('approve',digest)
  const peer = await start()
  const calls = await countPeerLookups(t,invite,a('share',digest).preview)
  const local = b('draft','examples/timeout.json').digest
  b('approve',local)
  async function retry(options) {
    const {retryToken, cards} = await search()
    assert.equal(cards[0].digest,local)
    return search({...options,retry:{token:retryToken,checksByDigest:{[local]:{localChecks:'failed'}}}})
  }
  assert.equal((await retry({peerNeed:false})).route,'local')
  assert.deepEqual(calls,[])
  const help = await retry({})
  assert.equal(help.cards[0].digest,peer.digest)
  assert.deepEqual(help.peerDecision,{lookup:true,reason:'failed_check'})
  assert.deepEqual(calls,[{url:'/lesson',body:''}])
})

test('one scoped retry after local failure respects permission, budget and exact revisions', async t => {
  const { a,b,receiver,search,start,digest,connect,invite } = await pair(t)
  a('approve',digest)
  const peer = await start()
  const calls = await countPeerLookups(t,invite,a('share',digest).preview)
  const learner = await connect('receiver','--learn')
  const alternative = structuredClone(run)
  alternative.events.at(-2).action = '通过本地历史记录核对提交结果'
  const {digest:local} = await call(learner,'experience_learn',alternative)
  b('approve',local)
  const traits = ['服务端成功记录数 = 1']
  const request = { acceptanceTraits:traits,modelProvider:'fixture',modelId:'test' }
  const first = async (args={}) => {
    const r = await search({...request,...args})
    assert.equal(r.route,'local')
    assert.equal(r.cards[0].digest,local)
    assert.ok(r.retryToken)
    return r
  }
  const failed = {localChecks:'failed',failedTraits:traits}
  const checksByDigest = { [local]:failed }
  const resume = (r, checks=checksByDigest) => ({ token:r.retryToken,checksByDigest:checks })
  const invalid = async args => {
    const res = await receiver.callTool({name:'experience_search',arguments:{...task,...request,allowPeer:true,...args}})
    assert.equal(res.isError,true)
  }
  const good = await search({...request,retry:resume(await first(),{[local]:{localChecks:'passed'}})})
  assert.equal(good.route,'local')
  assert.equal(good.cards[0].digest,local)
  for (const [before,after] of [[{peerBudget:0},{}],[{},{peerBudget:0}],[{},{allowPeer:false}]]) {
    const skipped = await search({...request,...after,retry:resume(await first(before))})
    assert.equal(skipped.route,'local')
    assert.deepEqual(skipped.cards,[])
    assert.equal(skipped.retryToken,undefined)
  }
  await invalid({ retry:resume(await first(),{ [peer.digest]:failed }) })
  await invalid({ retry:resume(await first(),{ [local]:{ ...failed,failedTraits:['different'] } }) })
  await invalid({ retry:resume(await first()),query:'另一任务' })
  await invalid({ retry:resume(await first()),riskClass:'external_write' })
  await invalid({ retry:resume(await first()),capabilities:[] })
  const original = await first()
  const retry = resume(original)
  assert.deepEqual(calls,[])
  const alternativeResult = await search({ ...request,retry })
  assert.equal(alternativeResult.route,'peer')
  assert.deepEqual(alternativeResult.cards.map(c=>c.digest),[peer.digest])
  assert.equal(alternativeResult.retryToken,undefined)
  const capsule = createTaskCapsule({ ...request, taxonomy:task.taxonomy,riskClass:task.riskClass,
    abstractIntent:task.query,constraints:[],omittedSensitiveFields:['rawPrompt'] })
  const plan = createContextPlan(capsule,[...original.cards,...alternativeResult.cards],
    {maxExperiences:1,estimatedMaxTokens:4096,checksByDigest})
  assert.deepEqual(plan.selections.map(s=>s.experienceRef.digest),[peer.digest])
  await invalid({retry})
  const last = await first()
  b('reject',local)
  const revoked = await search({...request,retry:resume(last,{[local]:{localChecks:'passed'}})})
  assert.equal(revoked.route,'local')
  assert.deepEqual(revoked.cards,[])
  assert.deepEqual(calls,[{url:'/lesson',body:''}])
  assert.equal(b('outcomes').feedback,0)
})

test('a passed revision keeps priority over unchecked matches without opening an extra peer lookup', async t => {
  const { a,b,receiver,search,start,digest,connect,invite } = await pair(t)
  a('approve',digest)
  const peer = await start()
  const calls = await countPeerLookups(t,invite,a('share',digest).preview)
  const learner = await connect('receiver','--learn')
  for (const action of ['核验提交历史记录','核对本地提交时间','查看服务端提交历史']) {
    const input = structuredClone(run)
    input.events.at(-2).action = action
    const entry = await call(learner,'experience_learn',input)
    b('approve',entry.digest)
  }
  const request = { maxCards:3,acceptanceTraits:['服务端成功记录数 = 1'] }
  const first = await search(request)
  assert.equal(first.cards.length,3)
  const [failed,untested,passed] = first.cards.map(c => c.digest)
  const mixed = { [failed]:{localChecks:'failed'}, [passed]:{localChecks:'passed'} }
  const retry = (result,checksByDigest=mixed,maxCards=3) => search({
    ...request,maxCards,retry:{token:result.retryToken,checksByDigest},
  })
  const prioritized = await retry(first)
  assert.deepEqual(prioritized.cards.map(c => c.digest),[passed,untested])
  assert.equal(prioritized.decisions[0].decision,'verify')
  assert.equal(prioritized.retryToken,undefined)
  const reduced = await retry(await search(request),mixed,1)
  assert.deepEqual(reduced.cards.map(c => c.digest),[passed])
  const limited = await search({...request,maxCards:1})
  const upgrade = await receiver.callTool({name:'experience_search',arguments:{
    ...task,...request,allowPeer:true,retry:{token:limited.retryToken,
      checksByDigest:{[limited.cards[0].digest]:{localChecks:'failed'}}},
  }})
  assert.equal(upgrade.isError,true)

  // The host already passed one option. Revocation must hide that option,
  // not silently convert the mixed result into permission to ask the peer.
  const last = await search(request)
  b('reject',passed)
  const withdrawn = await retry(last,{ ...mixed,[untested]:{localChecks:'failed'} },1)
  assert.equal(withdrawn.route,'local')
  assert.deepEqual(withdrawn.cards,[])
  assert.deepEqual(calls,[])
  const allFailed = await retry(await search(request),{
    [failed]:{localChecks:'failed'},[untested]:{localChecks:'failed'},
  },1)
  assert.deepEqual(allFailed.cards.map(c => c.digest),[peer.digest])
  assert.deepEqual(calls,[{url:'/lesson',body:''}])
})

test('a pending rename cannot undo the last rejection of a peer strategy', async t => {
  const { a,b,receiver,search,start,digest,read } = await pair(t,{peerNeed:true})
  a('approve',digest)
  const peer = await start()
  assert.equal((await search()).cards[0].digest,peer.digest)
  const copy = b('learn','examples/learning.json')
  b('reject',copy.digest)
  const renamed = await call(receiver,'experience_draft',{supersedes:copy.digest,title:'提交超时后核实处理结果'})
  await assert.rejects(read(peer))
  const pending = await search()
  assert.equal(pending.route,'blocked')
  assert.deepEqual(pending.cards,[])
  // Drafting still follows the newest revision, independently of routing.
  assert.equal(b('learn','examples/learning.json').digest,renamed.digest)
  b('approve',renamed.digest)
  assert.equal((await search()).cards[0].digest,renamed.digest)
})

test('a check name may itself begin with the verification prefix', async t => {
  const {b,connect,search} = await pair(t)
  const learner = await connect('receiver','--learn')
  const input = structuredClone(run)
  input.check.name = '核验次数'
  input.events.at(-1).check = input.check.name
  const {digest} = await call(learner,'experience_learn',input)
  b('approve',digest)
  for (const trait of ['核验次数 = 1','核验核验次数=1']) {
    const result = await search({allowPeer:false,acceptanceTraits:[trait]})
    assert.deepEqual(result.cards.map(c=>c.digest),[digest])
  }
  assert.deepEqual((await search({allowPeer:false,acceptanceTraits:['次数=1']})).cards,[])
})

test('rejecting an unread note never credits the later independent task improvement to reuse', async t => {
  const { b,receiver } = await pair(t)
  const {digest} = b('draft','examples/timeout.json')
  b('approve',digest)
  const [{experienceId,revision}] = b('list')
  await call(receiver, 'experience_feedback', { experienceId,revision,digest,decision:'rejected',outcome:'neutral',
    measurement:{runId:randomUUID(),before:false,after:true,extraCost:2} })
  const report = b('outcomes',digest)
  assert.deepEqual(report.stages,{measured:1,fetched:0,injected:0,adopted:0,retained:0,rolledBack:0})
  assert.equal(report.taskSummary.corrected,1)
  assert.equal(report.withoutAdoptionSummary.corrected,1)
  assert.equal(report.summary.corrected,0)
  assert.equal(report.summary.observedCost,2)
})
