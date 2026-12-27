// Only use reviewed, synthetic training summaries. No personal store or peer.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join,resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { assessTraining,training,types,rows } from './common.mjs'

const [folder,build='dist'] = process.argv.slice(2)
const dist = resolve(build)
const sdk = await import(pathToFileURL(join(dist,'client.js')))
const approved = JSON.parse(readFileSync(join(folder,'review.json'),'utf8'))
const runs = rows(folder,'train')
const root = mkdtempSync(join(tmpdir(),'aen-private-study-'))
const store = join(root,'notes.sqlite')
const cli = (...args) => JSON.parse(execFileSync(process.execPath,[join(dist,'aen.js'),'--store',store,...args],
  {encoding:'utf8',stdio:['ignore','pipe','pipe']}))
const client = new Client({name:'private-memory-study',version:'1'})
const cards = {}
try {
  const digests = {}
  for (const type of types) {
    const seed = approved[type]
    if (seed===null) continue
    assert.ok([81,82,83,84].includes(seed))
    const item = training(type,seed)
    const run = runs.find(r=>r.id===item.id)
    assert.ok(run?.status==='completed' && run.pass && assessTraining(item,run.answer))
    const path = join(root,type+'.json')
    writeFileSync(path,JSON.stringify({family:item.family,title:item.query,strategy:run.answer.lesson,
      avoid:run.answer.avoid,riskClass:'read_only',requiredCapabilities:[]}))
    const {digest} = cli('draft',path)
    cli('approve',digest)
    digests[type] = digest
  }
  await client.connect(new StdioClientTransport({command:process.execPath,stderr:'pipe',
    args:[join(dist,'codex.js'),'--store',store]}))
  for (const type of types) {
    const item = training(type,81)
    const args = {query:item.query,taxonomy:[item.family],capabilities:[],riskClass:'read_only',maxCards:1}
    const result = await client.callTool({name:'experience_search',arguments:args})
    assert.ok(!result.isError)
    const response = JSON.parse(result.content[0].text)
    assert.equal(response.route,'local')
    const capsule = sdk.createTaskCapsule({taxonomy:args.taxonomy,riskClass:args.riskClass,abstractIntent:args.query,
      constraints:[],acceptanceTraits:[],omittedSensitiveFields:['rawPrompt']})
    const plan = sdk.createContextPlan(capsule,response.cards,{maxExperiences:1,estimatedMaxTokens:2048})
    cards[type]=null
    await sdk.injectContextPlan({plan,
      source:{async read(ref,keys) {
        const sections={}
        for (const key of keys) {
          const uri='aexp://experiences/'+encodeURIComponent(ref.experienceId)+'/revisions/'+ref.revision+'/'+key
          const resource = JSON.parse((await client.readResource({uri})).contents[0].text)
          assert.deepEqual(resource.experienceRef,ref)
          assert.equal(resource.section,key)
          sections[key]=resource.content
        }
        return {experienceRef:ref,sections}
      }},
      async inject([{experienceRef,sections}]) {
        assert.equal(experienceRef.digest,digests[type],'Unexpected retrieval in shared private library')
        cards[type]=JSON.parse(sdk.formatVerificationContext(sections))
        return {injectedSections:Object.keys(sections)}
      },record() {},
    })
    console.log(type,approved[type],cards[type]?.titleAndIntendedUse ?? 'no injection')
  }
  const path=join(folder,'cards.json')
  if (existsSync(path)) assert.deepEqual(cards,JSON.parse(readFileSync(path,'utf8')))
  else writeFileSync(path,JSON.stringify(cards,null,2)+'\n',{flag:'wx'})
} finally {
  await client.close()
  rmSync(root,{recursive:true,force:true,maxRetries:5})
}
