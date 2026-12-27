import type { ExperienceCard, ExperienceRevision, SearchRequest } from './schemas.js'
import type { Applicability } from './components.js'

export interface MatchContext {
  query?: string
  modelProvider?: string
  modelId?: string
  modelMutability?: string
  harnessConfigurationDigest?: string
  harnessManifestDigest?: string
  context?: NonNullable<SearchRequest['context']>
  taskFamilies?: string[]
}

// Compare whole conditions only. A topic mentioned in a warning can still be a valid search.
function conditionText(value: string): string {
  return value.normalize('NFKC').toLowerCase().trim().replace(/\s+/gu, ' ').replace(/[.。!?]$/u, '').trimEnd()
}

function excluded(query: string | undefined, conditions: readonly string[] | undefined): boolean {
  if (!query || !conditions?.length) return false
  const key = conditionText(query)
  return key !== '' && conditions.some(condition => conditionText(condition) === key)
}

export function expired(experience: ExperienceRevision, now: Date): boolean {
  return [experience.applicability.expiresAt, experience.governance.retention?.expiresAt]
    .some(date => date !== undefined && Date.parse(date) <= now.getTime())
}

// A snapshot is provenance unless the publisher explicitly selects it.
export function matchScope(scope: Applicability, input: MatchContext): ExperienceCard['compatibility'] {
  if (excluded(input.query, scope.excludedConditions)) return 'incompatible'
  if (input.taskFamilies?.length && !input.taskFamilies.some(f => scope.taskFamilies.includes(f))) return 'incompatible'
  const { model, environment, capabilities } = input.context ?? {}
  const values: Record<string, string | undefined> = {
    'model.provider': model?.provider ?? input.modelProvider,
    'model.modelId': model?.modelId ?? input.modelId,
    'model.requestConfig.configDigest': model?.requestConfig?.configDigest,
    'model.declaredVersion': model?.declaredVersion,
    'harness.configurationDigest': input.context?.harnessConfigurationDigest ?? input.harnessConfigurationDigest,
    'harness.manifestDigest': input.context?.harnessManifestDigest ?? input.harnessManifestDigest,
    'environment.os.family': environment?.os?.family,
    'environment.os.version': environment?.os?.version,
    'environment.os.arch': environment?.os?.arch,
    'environment.containerImageDigest': environment?.containerImageDigest,
    'environment.dependencySetDigest': environment?.dependencySetDigest,
    'environment.region': environment?.region,
    'environment.hardwareClass': environment?.hardwareClass,
  }
  for (const [runtime, version] of Object.entries(environment?.runtime ?? {})) values['environment.runtime.' + runtime] = version
  const selectors = [...scope.modelSelectors ?? [], ...scope.harnessSelectors ?? [], ...scope.environmentSelectors ?? []]
  let unknown = false
  for (const s of selectors) {
    const actual = Object.hasOwn(values, s.path) ? values[s.path] : undefined
    if (actual === undefined || s.operator === 'semver') {
      unknown = true
      continue
    }
    if (s.operator === 'exists') continue
    if (Array.isArray(s.value) ? !s.value.includes(actual) : s.value !== actual) return 'incompatible'
  }
  for (const required of scope.requiredCapabilities ?? []) {
    if (!capabilities?.some(c => c.path === required.path && (required.operator === 'exists' ||
      (required.operator !== 'semver' && typeof c.value === 'string' &&
        (Array.isArray(required.value) ? required.value.includes(c.value) : required.value === c.value))))) return 'incompatible'
  }
  if (unknown) return 'unknown'
  return !selectors.length || (model?.mutability ?? input.modelMutability) === 'provider_mutable' ? 'compatible' : 'exact'
}

export function matchExperience(experience: ExperienceRevision, input: MatchContext, now: Date) {
  if (expired(experience, now)) return undefined
  if (excluded(input.query, experience.outOfScopeUses) || excluded(input.query, experience.recipe?.stopConditions)) {
    return undefined
  }
  const compatibility = matchScope(experience.applicability, input)
  if (compatibility === 'incompatible') return undefined
  const claims = experience.claims.filter(c => (!c.scope.expiresAt || Date.parse(c.scope.expiresAt) > now.getTime())
    && matchScope(c.scope, input) !== 'incompatible')
  if (!claims.length) return undefined
  const certain = claims.filter(c => matchScope(c.scope, input) !== 'unknown')
  const relevant = certain.length ? certain : claims
  const evidence = relevant.map(c => c.evidenceLevel).sort().at(-1)!
  return { compatibility: certain.length ? compatibility : 'unknown' as const, evidence, claims: relevant }
}

// Estimate entire keyed sections including JSON delimiters. UTF-8 bytes, not UTF-16 code units.
export function sectionTokens(key: string, value: unknown): number {
  return Math.max(1, Math.ceil(Buffer.byteLength(JSON.stringify({ [key]: value }), 'utf8') / 4))
}

export function cardSection(experience: ExperienceRevision) {
  return {
    title: experience.title, summary: experience.summary, intendedUses: experience.intendedUses,
    outOfScopeUses: experience.outOfScopeUses, knownFailureModes: experience.knownFailureModes,
    taskFamilies: experience.applicability.taskFamilies, safetyLabels: experience.governance.safetyLabels,
  }
}
