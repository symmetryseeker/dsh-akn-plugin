/** Deterministic lexical search within an already authorized, frozen partition.
 * Shared corpus statistics use only index text. Answers and outcome labels
 * must not be passed as query features. No model call, storage, or re-ranking. */
export interface IndexedEpisode {
  key: string
  source: string
  terms: string[]
}
export interface EpisodeHit {
  key: string
  source: string
  score: number
  overlap: number
}

export function createEpisodeIndex(items: readonly IndexedEpisode[]) {
  const ids = new Set<string>()
  const df = new Map<string, number>()
  const bySource = new Map<string, {key: string, length: number, counts: Map<string, number>}[]>()
  let total = 0
  for (const {key,source,terms} of items) {
    if (!key || !source || ids.has(key)) throw new Error('Invalid or duplicate episode')
    ids.add(key)
    const counts = new Map<string,number>()
    for (const w of terms) {
      if (!w) throw new Error('Empty index term')
      counts.set(w,(counts.get(w) ?? 0)+1)
    }
    for (const w of counts.keys()) df.set(w,(df.get(w) ?? 0)+1)
    const shard = bySource.get(source) ?? []
    shard.push({key,length:terms.length,counts})
    bySource.set(source,shard)
    total += terms.length
  }
  const n = items.length
  const average = total / (n || 1) || 1
  function rank(query: readonly string[], sources: readonly string[]) {
    const weights = [...new Set(query)].sort().map(w => {
      const freq = df.get(w) ?? 0
      return {w,weight:Math.log(1+(n-freq+0.5)/(freq+0.5))}
    })
    const hits: EpisodeHit[] = []
    for (const source of new Set(sources)) {
      for (const {key,length,counts} of bySource.get(source) ?? []) {
        const k = 1.2*(0.25+0.75*length/average)
        let score=0, overlap=0
        for (const {w,weight} of weights) {
          const count=counts.get(w) ?? 0
          if (!count) continue
          overlap++
          score += weight*count*2.2/(count+k)
        }
        if (overlap) hits.push({key,source,score:Math.round(score*1e9)/1e9,overlap})
      }
    }
    return hits.sort(compareHits)
  }
  return {rank}
}
export function compareHits(a: EpisodeHit,b: EpisodeHit) {
  return b.score-a.score || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
}
