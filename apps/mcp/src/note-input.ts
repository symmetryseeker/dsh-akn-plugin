import { z } from 'zod'

// Abstract names only. Never put a concrete tool endpoint or credential in a note.
export const capabilityNames = z.array(
  z.string().max(64).regex(/^[a-z][a-z0-9_-]*(?:\.[a-z][a-z0-9_-]*)*$/),
).max(16).refine(names => new Set(names).size === names.length, 'Duplicate capability')

export const riskClass = z.enum(['read_only', 'reversible_write', 'external_write', 'destructive'])

export function capabilitySelectors(names: string[]) {
  return names.map(path => ({ path, operator: 'equals' as const, value: 'available' }))
}
