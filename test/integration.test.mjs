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
    const search = () => call(client,'experience_search',{taxonomy:[example.family],riskClass:example.riskClass,maxCards:1})
    const {digest} = await call(client,'experience_draft',example)
    assert.equal(run('draft','examples/note.json').digest,digest)
    assert.equal(run('list').length,1)
    assert.equal(run('search','range').cards[0].digest,digest)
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
test('Codex requires explicit capabilities and a sufficient risk ceiling for scoped notes', async t => {
  const {store, run} = workspace(t)
  const client = await connect(t,'codex',store)
  try {
    const note = {
      ...example, title:'超时后先查状态', strategy:'先查询状态，确认没有成功后再重试。',
      avoid:'没有查询权限时停止。', requiredCapabilities:['status.read','request.retry'], riskClass:'external_write',
    }
    const {digest} = await call(client,'experience_draft',note)
    assert.deepEqual(run('search','超时').cards,[])
    assert.equal(run('search','超时','--capabilities',...note.requiredCapabilities).cards[0].digest,digest)
    run('approve',digest)
    const saved = run('show',digest)
    assert.equal(saved.task.riskClass,'external_write')
    assert.equal(saved.recipe.steps[0].riskClass,'external_write')
    assert.deepEqual(saved.recipe.steps[0].requiredCapabilities,saved.applicability.requiredCapabilities)
    assert.equal(saved.recipe.preconditions.length,2)
    const search = async args => (await call(client,'experience_search',{
      taxonomy:[example.family], query:'超时', riskClass:'external_write', ...args,
    })).cards
    const capabilities = note.requiredCapabilities
    assert.deepEqual(await search({constraints:['有查询权限']}),[])
    assert.deepEqual(await search({constraints:['没有查询权限'], capabilities:[]}),[])
    assert.deepEqual(await search({capabilities:['status.read']}),[])
    assert.deepEqual(await search({capabilities, riskClass:'read_only'}),[])
    assert.deepEqual(await search({capabilities, taxonomy:example.tags}),[])
    const [card] = await search({capabilities})
    assert.equal(card.digest,digest)
    assert.equal(card.compatibility,'compatible')
    assert.equal(card.maxEvidenceLevel,'H0')
    assert.ok((await client.callTool({name:'experience_draft',arguments:{
      ...note, requiredCapabilities:['status.read','status.read'],
    }})).isError)
  } finally { await client.close() }
})

test('Codex keeps undeclared risk and adverse local feedback visible for manual review only', async t => {
  const {store, run} = workspace(t)
  const client = await connect(t,'codex',store)
  try {
    const {riskClass,...legacy} = example
    const drafts = [legacy,example,{...example,title:'Review the boundary assumptions',strategy:'Confirm inclusivity with the specification.'}]
    const refs = []
    for (const note of drafts) {
      const {digest} = await call(client,'experience_draft',note)
      run('approve',digest)
      refs.push({experienceId:run('show',digest).experienceId, revision:1, digest})
    }
    const search = async () => (await call(client,'experience_search',{taxonomy:[example.family],riskClass})).cards
    const find = (cards,index) => cards.find(c=>c.digest === refs[index].digest)
    const before = await search()
    assert.equal(find(before,0).compatibility,'unknown')
    assert.ok(find(before,0).safetyLabels.includes('risk-unspecified'))
    assert.equal(find(before,1).compatibility,'compatible')
    await call(client,'experience_feedback',{...refs[1],decision:'rolled_back'})
    const after = await search()
    assert.equal(after[0].digest,refs[2].digest)
    assert.equal(find(after,1).compatibility,'unknown')
    assert.equal(find(after,1).maxEvidenceLevel,'H0')
    assert.ok(find(after,1).safetyLabels.includes('local-rollback-or-harm'))
    assert.ok(!find(after,0).safetyLabels.includes('local-rollback-or-harm'))
    await call(client,'experience_feedback',{...refs[2],decision:'viewed',outcome:'harmful'})
    assert.equal(find(await search(),2).compatibility,'unknown')
    assert.ok(!run('show',refs[2].digest).governance.safetyLabels.includes('local-rollback-or-harm'))
  } finally { await client.close() }
})

test('Generic MCP has exactly two tools',async t => {
  const client = await connect(t,'mcp',workspace(t).store)
  try {
    assert.deepEqual((await client.listTools()).tools.map(x=>x.name).sort(),['experience_feedback','experience_search'])
    const search = (await client.listTools()).tools.find(x=>x.name === 'experience_search')
    assert.equal(search.inputSchema.properties.capabilities,undefined)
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

test('metadata revisions retain rollback warnings until a changed strategy is reviewed and retested',async t => {
  const {dir,store,run} = workspace(t)
  const client = await connect(t,'codex',store)
  try {
    const original = JSON.parse(readFileSync('examples/timeout.json','utf8'))
    const draft = async note => (await call(client,'experience_draft',note)).digest
    const search = async () => (await call(client,'experience_search',{
      taxonomy:[original.family],riskClass:'read_only',capabilities:['status.read'],query:'超时',
    })).cards
    const first = await draft(original)
    run('approve', first)
    const [initial] = await search()
    const ref = {experienceId:initial.experienceId,revision:1,digest:first}
    const read = async (revision,section) => {
      const uri = 'aexp://experiences/'+encodeURIComponent(ref.experienceId)+'/revisions/'+revision+'/'+section
      return JSON.parse((await client.readResource({uri})).contents[0].text)
    }
    await call(client,'experience_feedback',{...ref,decision:'rolled_back',outcome:'harmful'})
    const edited = {...original, title:'超时后核实提交结果', tags:['timeout','status']}
    const second = await draft(edited)
    assert.notEqual(first,second)
    assert.deepEqual(run('show',second).supersedes,ref)
    assert.equal(run('show',second).revision,2)
    assert.equal(await draft(edited),second)
    assert.deepEqual((await search()).map(c=>c.digest),[first])
    await assert.rejects(read(2,'card'))
    run('approve',second)
    const cards = await search()
    assert.deepEqual(cards.map(c=>c.digest),[second])
    assert.equal(cards[0].experienceId,ref.experienceId)
    assert.equal(cards[0].compatibility,'unknown')
    assert.ok(cards[0].safetyLabels.includes('local-rollback-or-harm'))
    assert.ok((await read(2,'card')).content.safetyLabels.includes('local-rollback-or-harm'))
    assert.ok((await read(2,'recipe'))._meta.localWarnings.includes('local-rollback-or-harm'))
    assert.equal(run('show',second).governance.safetyLabels.includes('local-rollback-or-harm'),false)
    await assert.rejects(read(1,'recipe'))
    assert.throws(()=>run('approve',second,'--retested'))
    assert.throws(()=>run('approve',first))
    const path = join(dir,'changed.json')
    writeFileSync(path, JSON.stringify({...edited,strategy:'只核对服务端回执，交给值班人员决定下一步。'}))
    assert.throws(()=>run('draft',path,'--supersedes',first))
    const third = run('draft',path,'--supersedes',second).digest
    const changed = run('show',third)
    assert.equal(changed.experienceId,ref.experienceId)
    assert.equal(changed.revision,3)
    assert.equal(changed.supersedes.digest,second)
    run('approve',third)
    const [pending] = await search()
    assert.equal(pending.compatibility,'unknown')
    assert.ok(pending.safetyLabels.includes('local-retest-required'))
    run('approve',third,'--retested')
    const [verified] = await search()
    assert.equal(verified.compatibility,'compatible')
    assert.equal(verified.maxEvidenceLevel,'H0')
    assert.equal(verified.digest,third)
    await call(client,'experience_feedback',{...ref,revision:3,digest:third,decision:'viewed',outcome:'harmful'})
    assert.equal((await search())[0].compatibility,'unknown')
    run('reject',third)
    assert.deepEqual(await search(),[])
  } finally { await client.close() }
})

test('omitted requirements are unknown and explicitly empty requirements permit a match',async t => {
  const {store,run} = workspace(t)
  const client = await connect(t,'codex',store)
  try {
    const {requiredCapabilities,...omitted} = JSON.parse(readFileSync('examples/timeout.json','utf8'))
    const search = async () => (await call(client,'experience_search',{
      taxonomy:[omitted.family],riskClass:'read_only',query:'超时',capabilities:[],constraints:['没有查询权限'],
    })).cards
    const one = await call(client,'experience_draft',omitted)
    run('approve',one.digest)
    const [unknown] = await search()
    assert.equal(unknown.compatibility,'unknown')
    assert.ok(unknown.safetyLabels.includes('capabilities-unspecified'))
    const two = await call(client,'experience_draft',{...omitted,requiredCapabilities:[]})
    run('approve',two.digest)
    assert.equal((await search())[0].compatibility,'compatible')
  } finally { await client.close() }
})

test('MCP recall and a single SDK slot agree across positive hits and exclusions', async t => {
  const {createTaskCapsule,createContextPlan} = await import('../dist/client.js')
  const {store,run} = workspace(t)
  const client = await connect(t,'codex',store)
  const topics = ['网络超时','内存泄漏','缓存失效']
  const common = {taxonomy:[example.family],riskClass:'read_only',capabilities:[]}
  const search = async query => (await call(client,'experience_search',{...common,query})).cards
  try {
    for (const topic of topics) {
      const {digest} = await call(client,'experience_draft',{
        family:example.family,title:topic,strategy:'排查'+topic+'，对比出现前后的指标。',
        avoid:'不适用于'+topics.filter(x=>x!==topic).join('或')+'。',riskClass:'read_only',requiredCapabilities:[],
      })
      run('approve',digest)
      if (topic===topics[0]) assert.deepEqual(await search('内存泄漏'),[])
    }
    for (const query of [...topics,'指标']) {
      const cards = await search(query)
      if (query==='指标') assert.equal(cards.length,3)
      else assert.deepEqual(cards.map(c=>c.title),[query])
      const capsule = createTaskCapsule({taxonomy:common.taxonomy,riskClass:common.riskClass,abstractIntent:query,
        constraints:[],acceptanceTraits:[],omittedSensitiveFields:['rawPrompt']})
      const plan = createContextPlan(capsule,cards,{estimatedMaxTokens:4096,maxExperiences:1})
      assert.equal(plan.selections[0].experienceRef.digest,cards[0].digest)
    }
    const {digest} = await call(client,'experience_draft',{
      family:example.family,title:'只核对订单',strategy:'遇到归档订单时停止操作。',avoid:'归档订单。',
      riskClass:'read_only',requiredCapabilities:[],
    })
    run('approve',digest)
    assert.deepEqual(await search('归档订单'),[])
    assert.equal((await search('核对订单'))[0].digest,digest)
  } finally { await client.close() }
})
