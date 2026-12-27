#!/usr/bin/env node
import { Command } from 'commander'
import { readFileSync } from 'node:fs'
import { absCommand, parsePilotPreregistration, validatePilotPreregistration } from '@aen/evaluation'
import { validateProtocolObject } from '@aen/protocol'
import { LocalEvidenceStore, searchLocalExperiences } from '@aen/local-store'
import { recordNote } from './notes.js'
import { defaultStore } from './paths.js'
import { capabilityNames, capabilitySelectors } from '../../mcp/src/note-input.js'

const program = new Command().name('aen').description('Agent Experience Network · local-first preview')
  .option('--store <file>', 'Local AEN SQLite file', defaultStore)
const print = (x: unknown) => console.log(JSON.stringify(x, null, 2))
const json = (p: string) => JSON.parse(readFileSync(p,'utf8').replace(/^\uFEFF/, ''))
function local(fn: (store: LocalEvidenceStore) => unknown) {
  const store = new LocalEvidenceStore(program.opts().store)
  try { print(fn(store)) } finally { store.close() }
}
program.command('abs <action> [argument]').description('list | template T01..T08 | smoke | validate file | report file')
  .option('--formal','check prerequisites for B2+')
  .action((action,arg,options) => {
    const x = absCommand(action,arg,['report','validate'].includes(action) ? json(arg) : undefined,options.formal)
    print(x)
    if ('ok' in x && !x.ok) process.exitCode = 1
  })
program.command('check <file>').description('Validate a single immutable AEXP object').action(file => {
  const result = validateProtocolObject(json(file))
  print(result)
  if (!result.ok) process.exitCode = 1
})
program.command('pilot <file>').description('Check a frozen preregistration against the local store')
  .action(file => local(store => {
    const result = validatePilotPreregistration(store,parsePilotPreregistration(json(file)))
    if (!result.ok) process.exitCode = 1
    return result
  }))
program.command('draft <file>').description('Record one private H0 note. Never imports a transcript.')
  .action(file => local(store => ({ digest: recordNote(store,json(file)) })))
program.command('list').description('Inspect titles and decisions for local notes').action(() => local(store =>
  store.listObjects('experience_revision').map(row => ({
    title: store.getByDigest(row.digest)?.title, digest: row.digest, state: store.getExperienceReview(row.digest)?.state ?? 'draft',
  }))))
program.command('show <digest>').action(digest => local(store => store.inspect(digest)?.object))
for (const [command, state] of [['approve','approved_private'],['reject','rejected']] as const) {
  program.command(command + ' <digest>').description('Record a local decision for one exact note digest')
    .action(digest => local(store => {
      if (!/^sha256:[0-9a-f]{64}$/.test(digest) || store.inspect(digest)?.object.namespace !== 'local.aen.notes') {
        throw new Error('An exact local note digest is required')
      }
      return store.recordExperienceReview({selector:digest, state, reviewerActorId:'urn:aen:actor:local-editor'})
    }))
}
program.command('search [query]').description('Operator view, includes drafts')
  .option('--capabilities <names...>', 'Confirmed capability names for scoped notes')
  .action((query, options) => local(store => searchLocalExperiences(store, {
    query: query ?? '',
    ...(options.capabilities && { context: { capabilities: capabilitySelectors(capabilityNames.parse(options.capabilities)) } }),
  })))
try { await program.parseAsync() } catch (error) {
  console.error((error as Error).message)
  process.exitCode = 1
}
