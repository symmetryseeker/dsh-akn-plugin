/** Optional host-side advice for an already authorized read-only task. The host
 * supplies aggregate metadata only. The planner never opens files or emits commands. */
export function planReadOnlyInspection(input: {
  riskClass: string
  remainingCommands: number
  previewBytes: number
  guideBytes: number
  dataBytes: number
}) {
  const { riskClass, remainingCommands, previewBytes, guideBytes, dataBytes } = input
  if (![remainingCommands, previewBytes, guideBytes, dataBytes].every(n => Number.isSafeInteger(n) && n >= 0) ||
      !previewBytes || !Number.isSafeInteger(guideBytes + dataBytes)) throw new Error('Invalid inspection budget')
  if (riskClass !== 'read_only' || remainingCommands !== 2 || !guideBytes || guideBytes >= previewBytes ||
      guideBytes + dataBytes <= previewBytes) return undefined
  return {
    purpose: 'verification_only', riskClass, reservedForComputation: 1,
    sampleBytes: previewBytes - guideBytes,
    steps: ['inspect_guides_and_bounded_samples', 'compute_from_source_and_return_summary'],
  } as const
}
