import { z } from 'zod'
import { canonicalJson, sha256, type ExperienceRevision } from '@aen/protocol'
import { noteStrategyKey } from '@aen/local-store'
import { assertNoHazardousInstructions, assertNoRestrictedContent } from '@aen/promotion'
import { capabilityNames, riskClass } from '../../mcp/src/note-input.js'
import { note } from './notes.js'

// This is a scoped projection, never a copy of the private
// AEXP graph. Do not expose the author's IDs, trace, tags or approval history.
const lessonSchema = note.pick({ family: true, title: true, strategy: true, avoid: true }).extend({
  riskClass, requiredCapabilities: capabilityNames,
  conditions: z.array(z.string().min(1).max(1500)).max(8),
  checks: z.array(z.string().min(1).max(1500)).max(8),
}).strict()

export type Lesson = z.infer<typeof lessonSchema>

export function checkedLesson(input: unknown): Lesson {
  const result = lessonSchema.parse(input)
  assertNoRestrictedContent(result, 'Shared lesson')
  assertNoHazardousInstructions({ recipe: result }, 'Shared lesson')
  if (/https?:\/\/|file:\/\/|(?:^|\s)\/(?:[\w.-]+\/)+/iu.test(Object.values(result).join(' '))) {
    throw new Error('Remove links and paths before sharing')
  }
  return result
}

export function project(e: ExperienceRevision): Lesson {
  return checkedLesson({
    family: e.task.taxonomy[0], title: e.title, strategy: e.recipe?.strategy,
    riskClass: e.task.riskClass, requiredCapabilities: e.applicability.requiredCapabilities?.map(c => c.path) ?? [],
    avoid: e.outOfScopeUses[0], conditions: e.task.constraints, checks: e.recipe?.checkpoints.map(c => c.description) ?? [],
  })
}

// Bind receiver feedback to the exact, independently reviewed content, even
// after reconnecting with a different invitation. No private digest crosses.
export function peerRef(lesson: Lesson) {
  const digest = sha256(canonicalJson({ format: 'aen.peer.lesson.v1', lesson }))
  return { experienceId: 'urn:aen:peer:' + noteStrategyKey(lesson).slice(7) + ':' + digest.slice(7), revision: 1, digest }
}

export const invitation = z.strictObject({
  port: z.int().min(1).max(65535), token: z.string().regex(/^[0-9a-f]{64}$/),
  digest: z.string().regex(/^sha256:[0-9a-f]{64}$/), expires: z.int().positive(),
})

export const signal = z.strictObject({
  outcome: z.enum(['helpful', 'neutral', 'harmful', 'unknown']), rolledBack: z.boolean(),
})
