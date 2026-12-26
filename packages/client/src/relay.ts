/** Experimental in-process exchange for a single authorized workspace.
 * Callers supply already scoped, read-back digests. No transport, permission
 * change, re-publication, evidence upgrade, or arbitrary executable payloads.
 */
export interface RelaySeed {
  owner: number
  digest: string
}
export interface RelayDelivery {
  digest: string
  path: number[]
}

/** In a single authorized scope, a path is not an independent observation.
 * The caller resolves each immutable origin/revision to a canonical key and
 * authenticates the withdrawal set before passing it in. Keep the receiver's
 * own scores outside forwarded records. Conflicting payloads fail closed. */
export function distinctRevisions<T extends {revisionKey: string, contentId: string}>(
  deliveries: readonly T[], withdrawn: ReadonlySet<string>,
): T[] {
  const keep = new Map<string, T>()
  const conflicts = new Set<string>()
  for (const record of deliveries) {
    const {revisionKey,contentId} = record
    if (typeof revisionKey !== 'string' || !revisionKey.trim() || revisionKey.trim() !== revisionKey ||
        typeof contentId !== 'string' || !contentId.trim() || contentId.trim() !== contentId)
      throw new Error('Invalid revision or content ID')
    if (withdrawn.has(revisionKey) || conflicts.has(revisionKey)) continue
    const prior = keep.get(revisionKey)
    if (!prior) keep.set(revisionKey,record)
    else if (prior.contentId !== contentId) {
      conflicts.add(revisionKey)
      keep.delete(revisionKey)
    }
  }
  return [...keep.values()]
}

/** Advisory only. Calibrate the three conditional utilities on comparable
 * traffic before use. The loss interval covers the direct upstream edge.
 * Include any extra latency or message costs in the same unit as utility. */
export function compareRelayPaths(values: {
  directUp: number, directDown: number, via: number, extraCost: number,
  lossLow: number, lossHigh: number,
}) {
  const {directUp,directDown,via,extraCost,lossLow,lossHigh} = values
  if (![directUp,directDown,via,extraCost,lossLow,lossHigh].every(Number.isFinite) ||
      extraCost < 0 || lossLow < 0 || lossHigh > 1 || lossLow > lossHigh)
    throw new Error('Invalid path estimate')
  const difference = (q: number) => via - extraCost - ((1-q)*directUp+q*directDown)
  const x = difference(lossLow), y = difference(lossHigh)
  const worst = Math.min(x,y), best = Math.max(x,y)
  if (!Number.isFinite(worst) || !Number.isFinite(best)) throw new Error('Path utility overflow')
  const recommendation = worst > 0 ? 'relay' : best < 0 ? 'direct' : 'shadow'
  return {worst,best,recommendation}
}

export function relayRounds(size: number, step: 1 | -1, hops: number, seeds: readonly RelaySeed[]) {
  if (!Number.isSafeInteger(size) || size < 2 || size > 64 || (step !== 1 && step !== -1)
    || !Number.isSafeInteger(hops) || hops < 0 || hops >= size) throw new Error('Invalid relay limits')
  const inboxes: RelayDelivery[][] = Array.from({ length: size }, () => [])
  const known = new Set<string>()
  for (const { digest, owner } of seeds) {
    if (!Number.isSafeInteger(owner) || owner < 0 || owner >= size || !/^sha256:[a-f0-9]{64}$/.test(digest)) {
      throw new Error('Invalid scoped seed')
    }
    if (known.has(digest)) throw new Error('Duplicate origin')
    known.add(digest)
    inboxes[owner]!.push({ digest, path: [owner] })
  }
  const events: RelayDelivery[] = []
  for (let round = 1; round <= hops; round++) {
    const stage: RelayDelivery[] = []
    for (const [from, inbox] of inboxes.entries()) {
      const to = (from + step + size) % size
      for (const item of inbox) {
        if (item.path.length === round && !item.path.includes(to)) {
          stage.push({ digest: item.digest, path: [...item.path, to] })
        }
      }
    }
    for (const item of stage) inboxes[item.path.at(-1)!]!.push(item)
    events.push(...stage)
  }
  return { inboxes, events }
}
