import { canonicalJson, type MvpRankCandidate } from '@aen/protocol'
import type { LocalEvidenceStore, LocalExperienceSearchHit } from './index.js'
import { localAdoptionResult } from './measurement.js'
import { LOCAL_NOTES } from './note-history.js'
import { ftsText } from './query.js'

function topic(value: string) {
  return (ftsText(value).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(' ')
}

// Keep the lexical channels, task scope and compatibility fixed. A tag, a
// mention in a recipe or an auxiliary lookup cannot earn a task preference.
function group(candidate: MvpRankCandidate, hit: LocalExperienceSearchHit, query: string) {
  const { experience: e, compatibility } = candidate
  if (hit.state !== 'approved_private' || !hit.lexicalMatch || e.namespace !== LOCAL_NOTES ||
      e.governance.visibility !== 'private' || candidate.evidence !== 'H0' || candidate.contestedClaimIds?.length ||
      (compatibility !== 'compatible' && compatibility !== 'exact')) return
  const title = topic(e.title)
  if (!(' ' + title + ' ').includes(' ' + query + ' ') || topic(e.task.intent) !== title) return
  const { requiredCapabilities, ...scope } = e.applicability
  // For a single term such as "status", compare identical task titles only.
  return canonicalJson([hit.lexicalMatch, query.includes(' ') ? title === query : title,
    compatibility, e.task.taxonomy[0], e.task.riskClass, scope, requiredCapabilities?.map(canonicalJson).sort()])
}

function priority(store: LocalEvidenceStore, { experience }: MvpRankCandidate) {
  const result = localAdoptionResult(store, experience)
  if (result) return result === 'corrected' ? 2 : 0
  return store.localLearningSupport(experience) > 0 ? 1 : 0
}

// Permute existing recall slots only within a contiguous comparable group.
// Counts, votes and repeated imports never add points or change evidence.
export function preferPrivateReuse(store: LocalEvidenceStore, candidates: MvpRankCandidate[],
  hits: Map<string, LocalExperienceSearchHit>, query: string) {
  const reasons = new Map<string, string>()
  const phrase = topic(query)
  if (!phrase || candidates.length < 2) return reasons
  const groups = candidates.map(c => group(c, hits.get(c.experience.digest)!, phrase))
  for (let start = 0; start < candidates.length;) {
    let end = start + 1
    while (groups[start] && groups[end] === groups[start]) end++
    if (end > start + 1) {
      const ordered = candidates.slice(start, end).map(c => ({ c, priority: priority(store, c) }))
        .sort((a, b) => b.priority - a.priority)
      for (const [i, item] of ordered.entries()) {
        const c = item.c
        const reason = item.priority === 2 ? 'retained adoption with a measured correction'
          : item.priority === 1 ? 'reported recovery with a local trace' : 'no preference'
        if (item.priority || c.recallRank !== start + i) reasons.set(c.experience.digest,
          `Comparable private notes: ${reason} (original position ${c.recallRank + 1}, still H0).`)
        c.recallRank = start + i
      }
    }
    start = end
  }
  return reasons
}
