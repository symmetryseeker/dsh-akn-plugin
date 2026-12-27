import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const example = JSON.parse(readFileSync('examples/note.json','utf8'))
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'aen-test-'))
  const store = join(dir,'test.sqlite')
  t.after(() => rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100}))
  return {
    dir, store,
    run: (...args) => JSON.parse(execFileSync(process.execPath,['dist/aen.js','--store',store,...args],
      {encoding:'utf8',stdio:['ignore','pipe','pipe']})),
  }
}
async function connect(t, entry, store) {
  const client = new Client({ name:'aen-test',version:'0.1' })
  await client.connect(new StdioClientTransport({command:process.execPath,args:['dist/'+entry+'.js','--store',store],stderr:'inherit'}))
  return client
}
async function call(client, name, args) {
  const response = await client.callTool({name, arguments:args})
  assert.ok(!response.isError, response.content[0].text)
  return JSON.parse(response.content[0].text)
}

test('Codex exposes private approved notes only and respects withdrawal immediately', async t => {
  const {store,run} = workspace(t)
  const client = await connect(t,'codex',store)
  try {
    assert.deepEqual((await client.listTools()).tools.map(x=>x.name).sort(),
      ['experience_draft','experience_feedback','experience_search'])
    const profiles = await client.readResource({uri:'aexp://benchmarks/profiles'})
    assert.equal(JSON.parse(profiles.contents[0].text).length,8)
    const search = () => call(client,'experience_search',{taxonomy:[example.family],riskClass:'read_only',maxCards:1})
    const {digest} = await call(client,'experience_draft',example)
    assert.equal(run('draft','examples/note.json').digest,digest)
    assert.equal(run('list').length,1)
    assert.deepEqual((await search()).cards,[])
    const id = run('show',digest).experienceId
    const uri = 'aexp://experiences/'+encodeURIComponent(id)+'/revisions/1/recipe'
    await assert.rejects(client.readResource({uri}))
    run('approve',digest)
    for (let i=0;i<4;i++) await call(client,'experience_draft',{...example,title:'Pending '+i})
    const [card] = (await search()).cards
    assert.equal(card.digest,digest)
    assert.equal(card.maxEvidenceLevel,'H0')
    assert.deepEqual(card.availableSections,['card','recipe'])
    const result = await client.readResource({uri})
    assert.equal(JSON.parse(result.contents[0].text).content.strategy,example.strategy)
    await assert.rejects(client.readResource({uri:uri.replace('recipe','evidence')}))
    const feedback = {experienceId:id,revision:1,digest,decision:'viewed',outcome:'helpful'}
    assert.equal((await call(client,'experience_feedback',feedback)).changesEvidenceLevel,false)
    assert.ok((await client.callTool({name:'experience_feedback',arguments:{...feedback,digest:'sha256:'+'0'.repeat(64)}})).isError)
    run('reject',digest)
    assert.deepEqual((await search()).cards,[])
    await assert.rejects(client.readResource({uri}))
  } finally { await client.close() }
})
test('Generic MCP has exactly two tools',async t => {
  const client = await connect(t,'mcp',workspace(t).store)
  try {
    assert.deepEqual((await client.listTools()).tools.map(x=>x.name).sort(),['experience_feedback','experience_search'])
  } finally { await client.close() }
})
test('ABS drafts validate structurally but cannot count as a formal pilot', t => {
  const {dir,run} = workspace(t)
  const file = join(dir,'template.json')
  const smoke = run('abs','smoke')
  assert.equal(smoke.ok,true)
  assert.equal(smoke.eligibility,'ineligible')
  writeFileSync(file, JSON.stringify(run('abs','template','T01')))
  assert.equal(run('abs','validate',file).ok,true)
  assert.throws(()=>run('abs','validate',file,'--formal'))
})

test('Paired benchmark results preserve negative transfer and reject missing arms', t => {
  const {dir,run} = workspace(t)
  const sample = 'benchmarks/abs/example-synthetic.json'
  const report = run('abs','report',sample)
  const net = report.comparisons.find(x => x.base === 'A' && x.arm === 'D')
  assert.deepEqual([report.descriptiveOnly,report.runs,net.positive,net.negative,net.net],[true,10,0.5,0.5,0])
  const file = join(dir,'incomplete.json')
  writeFileSync(file, JSON.stringify(JSON.parse(readFileSync(sample,'utf8')).slice(1)))
  assert.throws(()=>run('abs','report',file))
})

test('AEXP reads the August 2026 revision and rejects its mismatched digest', t => {
  const {run} = workspace(t)
  const folder = 'test/fixtures/aexp-20260820/'
  const good = run('check',folder+'experience_revision.json')
  assert.equal(good.ok,true)
  assert.equal(good.value.digest,'sha256:f3e64b35f3b625cbcb4fbfa6f519e186e19449b5258dd80b6585594fef9a21d3')
  assert.throws(() => run('check',folder+'experience_revision-digest-mismatch.json'), error =>
    error.status === 1 && JSON.parse(error.stdout).issues.some(x => x.code === 'digest.mismatch'))
})
