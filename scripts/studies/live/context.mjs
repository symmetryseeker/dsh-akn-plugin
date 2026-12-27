// The host, not the model, performs the same one-card search for both treatments.
// Each task uses a clean receiver and a separate local publisher. No daily store is opened.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { config, hash } from './protocol.mjs'

export async function prepare(item, dist, optimized = false) {
  const sdk = await import(pathToFileURL(join(dist, 'client.js')))
  const root = mkdtempSync(join(tmpdir(), 'aen-pilot-'))
  const invite = join(root,'invitation.json')
  const clients = []
  let server
  async function cli(name, ...args) {
    const {stdout} = await promisify(execFile)(process.execPath, [join(dist,'aen.js'), '--store', join(root,name), ...args])
    return JSON.parse(stdout)
  }
  async function seed(name, note) {
    const path = join(root, name + '.json')
    writeFileSync(path, JSON.stringify({ ...note, family:item.family, riskClass:'read_only', requiredCapabilities:[] }))
    const { digest } = await cli(name, 'draft', path)
    await cli(name, 'approve', digest)
    return digest
  }
  try {
    await seed('receiver', item.local)
    const digest = await seed('author', item.peer)
    server = spawn(process.execPath, [join(dist,'aen.js'), '--store',join(root,'author'), 'share',digest,
      '--invite',invite,'--consent','--ttl','120'], { stdio:['ignore','pipe','pipe'] })
    const first = await Promise.race([once(server.stdout,'data').then(([b]) => JSON.parse(b.toString())),
      once(server,'exit').then(() => null)])
    if (!first?.ready) throw Error('Could not start fixture publisher for ' + item.id)
    const views = {}
    for (const arm of ['B','C']) {
      const client = new Client({name:'aen-live-pilot', version:'1'})
      clients.push(client)
      await client.connect(new StdioClientTransport({command:process.execPath, stderr:'pipe',
        args:[join(dist,'codex.js'),'--store',join(root,'receiver'), ...(arm==='C' ? ['--peer',invite] : [])]}))
      const query = { query:item.query, taxonomy:[item.family], capabilities:[], riskClass:'read_only',
        maxCards:config.maxCards, ...(arm==='C' ? { allowPeer:true, peerNeed:true, peerBudget:1 } : {}) }
      const start = performance.now()
      const response = await client.callTool({name:'experience_search',arguments:query})
      if (response.isError) throw Error('Search failed: ' + item.id + ' ' + response.content[0].text)
      const {route,cards} = JSON.parse(response.content[0].text)
      if (!['local','peer'].includes(route)) throw Error('Fixture access failed: ' + item.id + ' ' + route)
      const capsule = sdk.createTaskCapsule({taxonomy:query.taxonomy,riskClass:query.riskClass,abstractIntent:query.query,
        constraints:[],acceptanceTraits:[],omittedSensitiveFields:['rawPrompt']})
      const plan = sdk.createContextPlan(capsule,cards,{maxExperiences:config.maxCards,estimatedMaxTokens:config.estimatedMaxTokens})
      let context = ''
      const receipts = await sdk.injectContextPlan({plan,
        source:{ async read(ref, keys) {
          const sections = {}
          for (const name of keys) {
            const uri = 'aexp://experiences/' + encodeURIComponent(ref.experienceId) + '/revisions/' + ref.revision + '/' + name
            const resource = JSON.parse((await client.readResource({uri})).contents[0].text)
            if (resource.experienceRef.digest !== ref.digest || resource.section !== name) throw Error('Wrong revision')
            sections[name] = resource.content
          }
          return {experienceRef:ref,sections}
        }},
        async inject([{sections}]) {
          context = optimized ? sdk.formatVerificationContext(sections) : JSON.stringify(sections)
          return {injectedSections:Object.keys(sections)}
        }, record() {},
      })
      views[arm] = {route,context,lookupMs:Math.round(performance.now()-start),contextHash:hash(context),
        contextBytes:Buffer.byteLength(context), sections:receipts[0]?.injectedSections ?? []}
    }
    return views
  } finally {
    await Promise.allSettled(clients.map(c=>c.close()))
    if (server?.exitCode === null && !server.signalCode) {
      const done = once(server,'exit')
      server.kill('SIGTERM')
      await done
    }
    rmSync(root,{recursive:true,force:true,maxRetries:5})
  }
}
