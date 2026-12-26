/** Optional, pure selection rule for an authorized inbox. Validate signed source
 * identities, scope and permission BEFORE constructing these observations.
 * Repeated delivery and a new relay sender are not new evidence. */
export interface ScopedObservation {
  scope: string
  subject: string
  value: string
  evidence: string
  origin: string
  verified: boolean
  withdrawn: boolean
}

export function chooseCorroboratedValue(scope: string, subject: string, records: readonly ScopedObservation[]) {
  if (!scope || !subject) throw new Error('Missing decision scope')
  const unique = new Map<string, ScopedObservation>()
  const removed = new Set<string>()
  for (const item of records) {
    if (item.scope !== scope || item.subject !== subject) continue
    if (!item.evidence || !item.origin || !item.value) throw new Error('Incomplete provenance')
    if (item.withdrawn === true) removed.add(item.evidence)
    if (item.verified !== true || item.withdrawn !== false) continue
    const old = unique.get(item.evidence)
    if (old && (old.origin !== item.origin || old.value !== item.value)) removed.add(item.evidence)
    unique.set(item.evidence, item)
  }
  const votes = new Map<string,Set<string>>()
  for (const [id,x] of unique) {
    if (removed.has(id)) continue
    const choices = votes.get(x.origin) ?? new Set<string>()
    choices.add(x.value)
    votes.set(x.origin, choices)
  }
  const support = new Map<string,string[]>()
  for (const [origin,choices] of votes) {
    if (choices.size !== 1) continue
    const [value] = [...choices]
    const origins = support.get(value!) ?? []
    support.set(value!, [...origins, origin].sort())
  }
  const ranking = [...support].sort((a,b)=>b[1].length-a[1].length || a[0].localeCompare(b[0]))
  const winner = ranking[0]
  if (!winner || winner[1].length < 2) return { decision: 'local' as const, reason: 'insufficient' as const }
  if (ranking[1]?.[1].length === winner[1].length) return { decision: 'local' as const, reason: 'conflict' as const }
  const evidence = [...unique].filter(([id,x])=>!removed.has(id) && x.value===winner[0] && winner[1].includes(x.origin))
    .map(([id])=>id).sort()
  return { decision: 'use' as const, value: winner[0], origins: winner[1], evidence }
}
