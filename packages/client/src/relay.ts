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
