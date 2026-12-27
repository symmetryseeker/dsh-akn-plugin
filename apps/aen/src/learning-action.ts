interface Parameter {
  name: string
  value: number | boolean
  unit?: string | undefined
}
interface Operation {
  action: string
  parameters?: Parameter[] | undefined
}

// Recognize explicit attempt labels at the edges only. Limits such as
// "retry 3 times", "最多重试 3 次" and "page 3" describe the operation.
const ordinal = String.raw`(?:第\s*[\d一二三四五六七八九十百零两]+\s*次(?:\s*(?:重试|尝试))?|(?:attempt|retry|try)\s*#?\s*\d+\b(?!\s+times?\b)|\d+(?:st|nd|rd|th)\s+(?:attempt|retry)\b)`
const prefix = new RegExp(String.raw`^[(【\[]?\s*${ordinal}\s*[)】\]]?\s*(?:[:,]|-\s)?\s*`, 'iu')
const suffix = new RegExp(String.raw`(?:[(【\[]|[\s,:-]+|(?=第))${ordinal}\s*[)】\]]?[。.!]?$`, 'iu')

const timeScale = new Map<string, bigint>()
for (const [factor, names] of [
  [1n, 'milliseconds millisecond ms 毫秒'], [1000n, 'seconds second secs sec s 秒钟 秒'],
  [60000n, 'minutes minute mins min 分钟'], [3600000n, 'hours hour hrs hr h 小时'],
] as const) {
  for (const name of names.split(' ')) timeScale.set(name, factor)
}
const duration = new RegExp(String.raw`(?<![\d.])([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d{1,3})?)\s*(${[...timeScale.keys()].join('|')})(?![a-z])`, 'giu')

// Compare exact decimal magnitudes. Floating point multiplication would
// treat 1.001 s and 1001 ms as different settings.
function quantity(value: string, unit: string) {
  const factor = timeScale.get(unit.toLowerCase())
  if (!factor) return value + unit
  const [base = '', exponent = '0'] = value.split('e')
  const fraction = base.split('.')[1] ?? ''
  const ms = (BigInt(base.replace('.', '')) * factor).toString()
  if (ms === '0') return '0ms'
  const digits = ms.replace(/0+$/, '')
  return digits + 'e' + (Number(exponent) - fraction.length + ms.length - digits.length) + 'ms'
}

function comparable(text: string) {
  return text.normalize('NFKC').toLowerCase()
    .replace(prefix, '').replace(suffix, '').trim()
    .replace(duration, (_, value, unit) => quantity(value, unit))
    .replace(/[\s。、“”‘’]+|[.,:;!?]+$/gu, '')
}

function settings(event: Operation) {
  return new Map(event.parameters?.map(p => [p.name, quantity(String(p.value), p.unit ?? '')]))
}

/** Require an actual change from every failed attempt. Missing settings
 * cannot demonstrate a change. Only the successful instruction is returned. */
export function changedAction(next: Operation, attempted: Operation[]) {
  const key = comparable(next.action)
  if (!/\p{L}/u.test(key)) return
  const current = settings(next)
  for (const attempt of attempted) {
    const prior = comparable(attempt.action)
    if (!/\p{L}/u.test(prior)) return
    if (key !== prior) continue
    const earlier = settings(attempt)
    if (![...current].some(([name, value]) => earlier.has(name) && earlier.get(name) !== value)) return
  }
  // Never rewrite the reported instruction with the text matching rules.
  if (!next.parameters) return next.action
  const params = [...next.parameters].sort((a, b) => a.name < b.name ? -1 : 1)
  return next.action + ' (' + params.map(p => p.name + '=' + p.value + (p.unit ?? '')).join(', ') + ')'
}
