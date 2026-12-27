import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'

const run = JSON.parse(readFileSync('examples/learning.json', 'utf8'))
const [problem,,,correct,verify] = run.events
const next = {
  ...run, task: '再次检查另一区域的回执',
  events: [{ ...problem, type:'blocked', action:'尝试本地回执缓冲区' }, correct, { ...verify, target:2 }],
}

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(),'aen-local-learning-'))
  t.after(() => rmSync(dir,{ recursive:true, force:true, maxRetries:5 }))
  const store = join(dir,'private.sqlite')
  const args = ['dist/aen.js','--store',store]
  const cli = (...cmd) => JSON.parse(execFileSync(process.execPath,[...args,...cmd],{ stdio:'pipe' }))
  function submit(command, data) {
    const path = join(dir,'input.json')
    writeFileSync(path, JSON.stringify(data))
    return cli(command,path)
  }
  function sql(fn) {
    const db = new DatabaseSync(store)
    try { return fn(db) } finally { db.close() }
  }
  return { args, cli, sql, store, learn:input=>submit('learn',input), draft:input=>submit('draft',input) }
}

test('distinct verified reports accumulate privately without rewriting, approving or reopening an H0 note', t => {
  const { cli, learn, sql, store } = workspace(t)
  const first = learn(run)
  assert.equal(first.sourceAdded,true)
  assert.equal(first.reportedCorrections,1)
  const { digest } = first
  const original = cli('show',digest)
  const repeat = learn(Object.fromEntries(Object.entries(run).reverse()))
  assert.equal(repeat.sourceAdded,false)
  assert.equal(repeat.reportedCorrections,1)
  const second = learn(next)
  assert.equal(second.created,false)
  assert.equal(second.sourceAdded,true)
  assert.equal(second.digest,digest)
  assert.equal(second.state,'draft')
  assert.equal(second.reportedCorrections,2)
  assert.equal(learn(next).sourceAdded,false)
  const { sources } = cli('show',digest,'--sources')
  assert.deepEqual(sources.map(({ recordedAt,...entry })=>entry),[
    { sourceDigest:first.sourceDigest, trigger:'repeated_failure', fromSeq:1, correctionSeq:4, verificationSeq:5 },
    { sourceDigest:second.sourceDigest, trigger:'breakthrough', fromSeq:1, correctionSeq:2, verificationSeq:3 },
  ])
  assert.throws(()=>cli('share',digest))
  assert.equal(learn({ ...run,events:run.events.slice(0,-1) }).created,false)
  assert.equal(cli('list')[0].reportedCorrections,2)
  cli('approve',digest)
  const preview = cli('share',digest)
  const third = learn({ ...next, events:[{...next.events[0],type:'rework'},...next.events.slice(1)] })
  assert.equal(third.state,'approved_private')
  assert.equal(third.reportedCorrections,3)
  assert.deepEqual(cli('share',digest),preview)
  assert.ok(!JSON.stringify(preview).includes(third.sourceDigest))
  assert.deepEqual(cli('show',digest),original)
  assert.equal(original.claims[0].evidenceLevel,'H0')
  cli('reject',digest)
  const fourth = learn({ ...run, task:'补充核查待处理业务' })
  assert.equal(fourth.state,'rejected')
  assert.equal(fourth.reportedCorrections,4)
  assert.throws(()=>cli('share',digest))
  assert.equal(cli('list').length,1)
  for (const text of [next.task, next.events[0].action]) {
    assert.ok(!readFileSync(store).includes(Buffer.from(text)))
  }
  sql(db=>{
    assert.equal(db.prepare('SELECT count(*) AS n FROM objects').get().n,4)
    assert.equal(db.prepare('SELECT count(*) AS n FROM experience_review_events').get().n,2)
    assert.equal(db.prepare('SELECT count(*) AS n FROM objects WHERE canonical_json LIKE ?')
      .get('%'+second.sourceDigest+'%').n,0)
  })
})

test('editorial revisions share the source trace, but changed strategies and forged links do not', t => {
  const { cli, sql, learn, draft } = workspace(t)
  const { digest } = learn(run)
  const renamed = draft({ supersedes:digest, title:'核验处理状态' }).digest
  assert.equal(learn(next).digest,renamed)
  assert.equal(cli('show',digest,'--sources').reportedCorrections,2)
  assert.equal(cli('show',renamed,'--sources').reportedCorrections,2)
  const edited = draft({ supersedes:renamed, family:run.family, title:run.task, strategy:'先人工确认当前范围。',
    avoid:'无法核验时停止。', riskClass:'read_only', requiredCapabilities:[] }).digest
  const forgedTarget = cli('show',edited).evidenceRefs[0]
  sql(db=>{
    db.prepare(`INSERT INTO object_links(source_digest,relation,target_digest,target_type,target_id)
      VALUES (?,'evidenceRefs[0]',?,?,?)`).run(cli('show',digest).evidenceRefs[0].digest,
      forgedTarget.digest,forgedTarget.objectType,forgedTarget.refId)
  })
  assert.deepEqual(cli('show',edited,'--sources').sources,[])
  assert.equal(learn(run).sourceAdded,false)
  assert.equal(cli('list').find(row=>row.digest===edited).reportedCorrections,0)
  assert.throws(()=>cli('show',forgedTarget.digest,'--sources'))
})

for (const version of [3,4,5,6]) test('v'+version+' upgrade keeps private source identity and approval', t => {
  const { cli, sql, learn } = workspace(t)
  const { digest,sourceDigest } = learn(run)
  cli('approve',digest)
  const before = cli('show',digest)
  sql(db=>{
    db.exec('DROP TABLE local_learning_sources')
    if (version<6) db.exec('DROP TABLE local_peer_reads; DROP INDEX feedback_peer_strategy_idx')
    if (version<5) db.exec('DROP TABLE local_note_keys; DROP INDEX feedback_experience_idx')
    db.exec('PRAGMA user_version = '+version)
  })
  const replay = learn(run)
  assert.equal(replay.sourceAdded,false)
  assert.equal(replay.state,'approved_private')
  assert.equal(replay.reportedCorrections,1)
  assert.equal(cli('show',digest,'--sources').sources[0].sourceDigest,sourceDigest)
  assert.equal(learn(next).reportedCorrections,2)
  assert.deepEqual(cli('show',digest),before)
  sql(db=>{
    assert.equal(db.prepare('PRAGMA user_version').get().user_version,7)
    assert.equal(db.prepare('SELECT count(*) AS n FROM experience_review_events').get().n,1)
  })
})

test('concurrent host hooks record the same source and note only once', async t => {
  const { args,cli } = workspace(t)
  const calls = await Promise.all(Array.from({length:3},async ()=>{
    const result = await promisify(execFile)(process.execPath,[...args,'learn','examples/learning.json'])
    return JSON.parse(result.stdout)
  }))
  assert.equal(new Set(calls.map(result=>result.digest)).size,1)
  assert.equal(calls.filter(result=>result.sourceAdded).length,1)
  assert.equal(calls.filter(result=>result.created).length,1)
  assert.equal(cli('list')[0].reportedCorrections,1)
})
