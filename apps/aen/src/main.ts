#!/usr/bin/env node
import { Command } from 'commander'
import { readFileSync } from 'node:fs'
import { absCommand, parsePilotPreregistration, validatePilotPreregistration } from '@aen/evaluation'
import { validateProtocolObject, type ExperienceRevision } from '@aen/protocol'
import { LOCAL_NOTES, LocalEvidenceStore, RETESTED, searchLocalExperiences } from '@aen/local-store'
import { recordNote } from './notes.js'
import { registerLearnCommand } from './learn.js'
import { reuseReport } from './outcomes.js'
import { registerShareCommand } from './share.js'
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
registerLearnCommand(program, local)
registerShareCommand(program)
program.command('outcomes [digest]').description('Summarize host-reported outcomes and separate peer signals')
  .option('--cohort <file>', 'Evaluate a fixed list of run IDs, including unsearched tasks and misses')
  .action((digest, options) => local(store => reuseReport(store, digest,
    options.cohort === undefined ? undefined : json(options.cohort))))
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
  .option('--supersedes <digest>', 'Revise a local note using its latest digest')
  .action((file, options) => local(store => {
    const input = json(file)
    if (options.supersedes !== undefined) {
      if (input.supersedes && input.supersedes !== options.supersedes) throw new Error('Conflicting predecessor digests')
      input.supersedes = options.supersedes
    }
    return {digest: recordNote(store,input)}
  }))
program.command('list').description('Inspect titles and decisions for local notes').action(() => local(store =>
  store.listObjects('experience_revision').map(row => {
    const experience = store.getByDigest(row.digest) as ExperienceRevision
    return { title:experience.title, experienceId:row.refId, revision:row.revision, digest:row.digest,
      state:store.getExperienceReview(row.digest)?.state ?? 'draft', superseded:store.isSupersededNote(experience),
      reportedCorrections:store.localLearningSupport(experience),
      warnings:store.localNoteWarnings(experience) }
  })))
program.command('show <digest>')
  .option('--sources', 'Inspect local reported corrections, deduplicated by structured run digest')
  .action((digest, options) => local(store => {
    const object = store.inspect(digest)?.object
    if (!options.sources) return object
    if (object?.objectType !== 'experience_revision' || object.namespace !== LOCAL_NOTES ||
        (object as ExperienceRevision).governance.visibility !== 'private' || object.digest !== digest) throw new Error('Expected an exact private note digest')
    const sources = store.localLearningSources(object as ExperienceRevision)
    return { digest, reportedCorrections: sources.length, sources }
  }))
for (const [command, state] of [['approve','approved_private'],['reject','rejected']] as const) {
  const decision = program.command(command + ' <digest>').description('Record a local decision for one exact note digest')
  if (command === 'approve') decision.option('--retested', 'Confirm you retested the changed strategy after an earlier rollback')
  decision.action((digest, options) => local(store => {
    if (!/^sha256:[0-9a-f]{64}$/.test(digest) || store.inspect(digest)?.object.namespace !== LOCAL_NOTES) {
      throw new Error('An exact local note digest is required')
    }
    return store.recordExperienceReview({selector:digest, state, reviewerActorId:'urn:aen:actor:local-editor',
      ...(options.retested && { note: RETESTED })})
  }))
}
program.command('search [query]').description('Operator view, includes drafts')
  .option('--intent <text>', 'Additional abstract intent, searched alongside the local query')
  .option('--capabilities <names...>', 'Confirmed capability names for scoped notes')
  .action((query, options) => local(store => searchLocalExperiences(store, {
    query: query ?? options.intent ?? '',
    ...(options.capabilities && { context: { capabilities: capabilitySelectors(capabilityNames.parse(options.capabilities)) } }),
  }, new Date(), undefined, options.intent)))
try { await program.parseAsync() } catch (error) {
  console.error((error as Error).message)
  process.exitCode = 1
}
