import { isDeepStrictEqual } from 'node:util'
import type { JsonRecord } from '@aen/protocol'

/** Optional rendering inside a verification-only host callback. It grants no authority.
 * Keep the raw sections for plan checks, governance, budgeting and receipts. */
export function formatVerificationContext(sections: JsonRecord): string {
  const full = JSON.stringify(sections)
  const card = sections.card as JsonRecord | undefined
  const recipe = sections.recipe as JsonRecord | undefined
  if (!card || !recipe || !Array.isArray(recipe.steps) || recipe.steps.length !== 1) return full
  const { title, taskFamilies, safetyLabels, summary } = card
  const { preconditions, checkpoints, stopConditions } = recipe
  const requiredCapabilities = recipe.steps[0]?.requiredCapabilities
  if (typeof title !== 'string' || !title.trim() || typeof summary !== 'string' || !summary.trim() ||
      !Array.isArray(safetyLabels) || !safetyLabels.includes('unverified') ||
      !safetyLabels.includes('no-automatic-execution') || !safetyLabels.includes('declared-risk:read_only') ||
      !Array.isArray(taskFamilies) || !Array.isArray(stopConditions) || !stopConditions.length ||
      !Array.isArray(requiredCapabilities) || !Array.isArray(preconditions) || !Array.isArray(checkpoints)) return full

  // Rebuild the entire source shape from the proposed rendering. Any difference
  // (including an extension, a distinct warning or another section) requires full JSON.
  const step = { stepId: 'review', riskClass: 'read_only', requiredCapabilities }
  if (!isDeepStrictEqual(sections, {
    card: { title, taskFamilies, safetyLabels, summary, intendedUses: [title],
      knownFailureModes: stopConditions, outOfScopeUses: stopConditions },
    recipe: { strategy: summary, preconditions, checkpoints, stopConditions,
      steps: [{ ...step, instruction: summary }], fallbacks: [] },
  })) return full

  return JSON.stringify({
    titleAndIntendedUse: title, taskFamilies, safetyLabels, ...step,
    preconditions, strategy: summary, checkpoints,
    'stopConditions / knownFailureModes / outOfScopeUses': stopConditions,
  })
}
