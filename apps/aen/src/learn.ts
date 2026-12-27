import { readFileSync, statSync } from 'node:fs'
import type { Command } from 'commander'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { ABS_PROFILES } from '@aen/evaluation'
import type { LocalEvidenceStore } from '@aen/local-store'
import { assertNoHazardousInstructions, assertNoRestrictedContent } from '@aen/promotion'
import { canonicalJson, sha256 } from '@aen/protocol'
import { capabilityNames, riskClass } from '../../mcp/src/note-input.js'
import { changedAction } from './learning-action.js'
import { type LearningOrigin, recordLearnedNote } from './notes.js'

// Accept a small event vocabulary only. Never import host transcripts, commands or output logs.
const roleLabel = /(?:^|\s)(?:user|assistant|system|developer|tool|用户|助手|系统)\s*[:：]/iu
const summary = (limit: number) => z.string().min(1).max(limit).refine(text =>
  text.trim() === text && /[\p{L}\p{N}]/u.test(text) && !roleLabel.test(text) &&
  !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\\/@]|\d{9,}/u.test(text),
  'Use a single de-identified line without roles, paths, URLs or identifiers')
const checkName = summary(100)
const measured = z.union([z.boolean(), z.number().min(-1e8).max(1e8)])
const parameter = z.strictObject({
  name: summary(32).regex(/^\p{L}[\p{L}\p{N}_.-]*$/u)
    .refine(name => name.toLowerCase() !== 'attempt', 'Use the separate attempt field for the retry number'),
  value: measured,
  unit: z.string().max(12).regex(/^[\p{L}%]+$/u).optional(),
}).refine(p => p.unit === undefined || typeof p.value === 'number', 'Only numbers take a unit')
const operation = {
  action: summary(300),
  attempt: z.int().min(1).max(1e6).optional().describe('Attempt number, never a change of strategy'),
  parameters: z.array(parameter).min(1).max(8)
    .refine(params => new Set(params.map(p => p.name)).size === params.length, 'Duplicate parameter')
    .optional().describe('De-identified operational settings. Use the same names across attempts.'),
}
const runInput = z.strictObject({
  family: z.enum(ABS_PROFILES.map(profile => profile[1])),
  task: summary(150),
  completed: z.literal(true),
  check: z.strictObject({ name: checkName, expected: measured }).describe('The original acceptance criterion'),
  events: z.array(z.discriminatedUnion('type', [
    z.strictObject({ type: z.enum(['failure', 'rework', 'blocked']), ...operation, signal: summary(150) }),
    z.strictObject({ type: z.literal('success'), ...operation }),
    z.strictObject({ type: z.literal('correction'), ...operation, riskClass, requiredCapabilities: capabilityNames }),
    z.strictObject({
      type: z.literal('verification'), target: z.number().int().min(1).max(31)
        .describe('One-based event number of the immediately preceding correction'),
      check: checkName, actual: measured, passed: z.boolean(),
    }),
  ])).min(1).max(32),
})
type Run = z.infer<typeof runInput>

function learn(store: LocalEvidenceStore, run: Run) {
  // Scan discarded attempts too. Only the derived advice and source metadata are persisted.
  assertNoRestrictedContent(run, 'structured run')
  assertNoHazardousInstructions({ recipe: run }, 'structured run')
  const { events, check } = run
  const sourceDigest = sha256(canonicalJson(run))
  const skip = (reason: string) => ({ created: false, reason, sourceDigest, requiresLocalReview: false })
  for (const [index, event] of events.entries()) {
    if (event.type !== 'verification') continue
    if (event.target !== index || events[index - 1]?.type !== 'correction' || event.check !== check.name) {
      throw new Error('Verification must check the immediately preceding correction against the original criterion')
    }
    if (event.passed !== (check.expected === event.actual)) {
      throw new Error('Verification verdict disagrees with the acceptance criterion')
    }
  }

  // Only the final, uninterrupted recovery can qualify. Never pair an earlier success
  // with a later action, or count failures across different symptoms.
  const verification = events.at(-1)
  const correction = events.at(-2)
  const problem = events.at(-3)
  if (verification?.type !== 'verification' || !verification.passed || correction?.type !== 'correction') {
    return skip('no_final_verified_correction')
  }
  if (!problem || !('signal' in problem)) return skip('no_problem_signal')
  let start = events.length - 3
  if (problem.type === 'failure') {
    while (start > 0) {
      const prior = events[start - 1]
      if (prior?.type !== 'failure' || prior.signal !== problem.signal) break
      start--
    }
    if (events.length - 2 - start < 2) return skip('isolated_failure')
  }
  const nextAction = changedAction(correction, events.slice(start, -2).filter(e => 'action' in e))
  if (!nextAction) return skip('unchanged_action')
  const trigger = problem.type === 'failure' ? 'repeated_failure'
    : problem.type === 'blocked' ? 'breakthrough' : 'rework'
  const zh = /\p{Script=Han}/u.test(correction.action + problem.signal + check.name)
  const criterion = check.name + ' = ' + check.expected
  const checkpoint = (zh ? '核验' : 'Verify ') + criterion
  const origin: LearningOrigin = {
    sourceDigest, trigger, fromSeq: start + 1, correctionSeq: verification.target,
    verificationSeq: events.length, signal: problem.signal, checkpoint,
  }
  const result = recordLearnedNote(store, {
    family: run.family, title: run.task,
    strategy: zh ? '遇到“' + problem.signal + '”时，' + nextAction + '。' + checkpoint + '。'
      : 'When ' + problem.signal + ', ' + nextAction + '. ' + checkpoint + '.',
    avoid: zh ? '若条件不符、缺少所需能力或无法确认“' + criterion + '”，停止并交由人工复核。'
      : 'Stop for review if prerequisites are missing or you cannot confirm ' + criterion + '.',
    riskClass: correction.riskClass, requiredCapabilities: correction.requiredCapabilities,
  }, origin)
  const state = store.getExperienceReview(result.digest)?.state ?? 'draft'
  return { ...result, trigger, sourceDigest, state, requiresLocalReview: state === 'draft',
    ...(!result.created && { reason: 'existing_strategy' }) }
}

export function registerLearnCommand(program: Command, withStore: (fn: (store: LocalEvidenceStore) => unknown) => void) {
  program.command('learn <file>').description('Add a private reported correction or create an H0 draft. Use - for stdin.')
    .action(async (file: string) => {
      let data: Buffer
      if (file === '-') {
        const chunks: Buffer[] = []
        let bytes = 0
        for await (const chunk of process.stdin) {
          bytes += chunk.length
          if (bytes > 65536) throw new Error('Structured run exceeds 64 KiB')
          chunks.push(chunk)
        }
        data = Buffer.concat(chunks)
      } else {
        const info = statSync(file)
        if (!info.isFile() || info.size > 65536) throw new Error('Expected a structured run file up to 64 KiB')
        data = readFileSync(file)
      }
      let input: unknown
      try { input = JSON.parse(data.toString('utf8').replace(/^\uFEFF/, '')) }
      catch { throw new Error('Expected structured run JSON') }
      const parsed = runInput.safeParse(input)
      if (!parsed.success) throw new Error('Invalid structured run. See examples/learning.json')
      withStore(store => learn(store, parsed.data))
    })
}

export function registerLearnTool(server: McpServer, store: LocalEvidenceStore) {
  server.registerTool('experience_learn', {
    title: 'Derive a private draft from a completed run',
    description: 'Submit one authorized, de-identified completed run. No raw text, prompts, identifiers, paths or credentials. Include consecutive same-signal failures, rework or a blocked attempt, a changed correction, then its verification against the original check. Records one local source per distinct report. Creates at most one private H0 draft for human review. No approval or sharing.',
    inputSchema: runInput,
  }, async input => ({ content: [{ type: 'text', text: JSON.stringify(learn(store, input)) }] }))
}
