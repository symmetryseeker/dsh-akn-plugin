// The v5 index and all queries use the same overlapping Han pairs. Quoting
// the whole sequence requires adjacent pairs, even in expanded expressions.
export function ftsText(value: string): string {
  return value.normalize('NFC').replace(/\p{Script=Han}{2,}/gu, run => {
    const chars = Array.from(run)
    return ' ' + chars.slice(1).map((c, i) => chars[i]! + c).join(' ') + ' '
  })
}

function literal(term: string) {
  return '"' + ftsText(term).replaceAll('"', '""') + '"'
}

const inspect = ['查询', '查看', '查验', '核对', '检查', '核实', '确认', '核验', 'check', 'inspect', 'verify', 'query', 'look up']
const status = ['状态', '进度', 'status', 'state', 'progress']
// Small, local and inspectable. A related word can replace one concept,
// never the entire query. Unknown subject terms must match as written.
const groups = [
  inspect, status,
  ['超时', '逾时', '超出时限', '超出时间限制', '未响应', '无响应', 'timeout', 'timed out', 'time out'],
  ['提交', '递交', 'submit', 'submitted', 'submission', 'submissions'],
  ['请求', '调用', '接口', 'request', 'requests', 'api'],
  ['服务端', '服务器', 'server'],
  ['响应', '应答', 'response'],
  ['结果', '结果值', 'outcome', 'result', 'results'],
  ['边界', '边界条件', '端点', '界限', 'boundary', 'boundaries', 'endpoint', 'endpoints'],
  ['测试', '测试用例', '测例', 'test', 'tests', 'testing'],
  ['回归', 'regression', 'regressions'],
  ['缓存', 'cache', 'caching'],
  ['失效', '过期', 'expired', 'expiration', 'invalidation'],
  ['内存', 'memory'],
  ['泄漏', '泄露', 'leak', 'leaks'],
  ['取消', 'cancel', 'cancellation'],
  ['幂等', '幂等性', 'idempotent', 'idempotency'],
]
const synonyms = new Map(groups.flatMap(group => group.map(word => [word, group] as const)))
const fillers = new Set('请问 如何 怎么 怎样 怎么办 该 要 了 的 吗 呢 后 时 先 在 如何处理 please how do can i to the a an after before when'.split(' '))
const words = new Intl.Segmenter('zh', { granularity: 'word' })
// Keep known multi-character words intact across ICU versions.
const phrases = [...synonyms.keys(), ...fillers].filter(s => s.includes(' ') || /\p{Script=Han}{2}/u.test(s))
const split = new RegExp('(' + phrases.sort((a, b) => b.length - a.length)
  .map(p => p.includes(' ') ? '\\b' + p + '\\b' : p).join('|') + ')', 'gu')
const prevention = /(?:避免|防止|防范|预防|防止出现)(?:重复|二次|多次)|\b(?:avoid|prevent|stop) (?:duplicate|double|repeated)\b/gu
const repeatAction = /(?:重复|再次|重新|直接|二次|自动)(?:提交|发送|执行|调用)|重试|重发|重提|重跑|重放|删除|清空|覆盖/u
const repeatEnglish = /\b(?:retry|retries|resubmit|replay|delete|overwrite|re-submit|submit again|duplicate submissions?)\b/u

function any(terms: string[]) {
  return '(' + terms.map(literal).join(' OR ') + ')'
}

// A duplicate-prevention question can also be answered by checking the
// outcome of an earlier operation. Both the operation and the safeguard
// must have positive evidence. Never infer permission to perform it again.
const guard = '(' + any(['防重', '去重', '幂等', '防止重复', '避免重复', 'deduplicate', 'idempotency', 'idempotent']) +
  ' OR (' + any(inspect) + ' AND ' + any([...status, '已处理', '结果', 'outcome', 'result']) + '))'

function expand(subject: string, prevent: boolean): { expression: string; reason: string } | undefined {
  const terms = new Set<string>()
  for (const part of subject.split(split)) {
    if (fillers.has(part)) continue
    if (synonyms.has(part)) {
      terms.add(part)
    } else {
      for (const { segment, isWordLike } of words.segment(part)) {
        if (!isWordLike || fillers.has(segment)) continue
        if (/^\p{Script=Han}$/u.test(segment)) return undefined
        terms.add(segment)
      }
    }
    if (terms.size > 12) return undefined
  }
  if (terms.size === 0) return undefined
  const [first] = terms
  if (first && /^(fix|debug|repair|resolve|troubleshoot|修复|排查)$/.test(first)) {
    if (terms.size < 3) return undefined
    terms.delete(first)
  }
  const clauses = new Set<string>()
  for (const term of terms) {
    const alternatives = synonyms.get(term) ??
      (/^[a-z]{3,}[^aeiou]y$/.test(term) ? [term, term.slice(0, -1) + 'ies'] : undefined)
    clauses.add(alternatives ? any(alternatives) : literal(term))
  }
  if (prevent) clauses.add(guard)
  return {
    expression: [...clauses].join(' AND '),
    reason: prevent ? 'duplicate prevention or prior outcome check' : 'segmented terms or bilingual synonyms',
  }
}

interface Channel {
  strict: string
  expanded?: { expression: string; reason: string }
  requireLiteral: boolean
}

function channel(value: string): Channel | undefined {
  if (value.length > 2000) return undefined
  const tokens = (value.normalize('NFC').match(/[\p{L}\p{N}_-]+/gu) ?? []).filter(t => /[\p{L}\p{N}]/u.test(t))
  if (!tokens.length || tokens.length > 16) return undefined
  const strict = tokens.map(t => literal(t) + '*').join(' AND ')
  // Never split a request for a potentially harmful action into a looser
  // conjunction, or let the second input substitute a different operation.
  const text = value.normalize('NFKC').toLowerCase().trim()
  const subject = text.replace(prevention, ' ')
  const requireLiteral = repeatAction.test(subject) || repeatEnglish.test(subject)
  const expanded = requireLiteral ? undefined : expand(subject, text !== subject)
  return { strict, ...(expanded && { expanded }), requireLiteral }
}

/** Each FTS scan is index-backed. Group by the immutable row before paging,
 * so two queries cannot duplicate a card or crowd each other out at top K. */
export function localQuery(query: string, secondaryQuery?: string) {
  const values = [...new Set([query, secondaryQuery ?? ''].map(s => s.trim()).filter(Boolean))]
  if (!values.length) return undefined
  const channels = values.map(channel)
  const scans: string[] = []
  const params: string[] = []
  const required: string[] = []
  const columns = ['primary_hit', 'secondary_hit']
  for (const [i, c] of channels.entries()) {
    if (!c) return null
    if (c.requireLiteral) required.push('MAX(' + columns[i] + ') = 2')
    for (const [strength, expression] of [[2, c.strict], [1, c.expanded?.expression]] as const) {
      if (!expression) continue
      scans.push(`SELECT rowid AS hit, rank AS score, ${i === 0 ? strength : 0} AS primary_hit,
        ${i === 1 ? strength : 0} AS secondary_hit FROM experience_fts WHERE experience_fts MATCH ?`)
      params.push(expression)
    }
  }
  const sql = `
    SELECT hit, MIN(score) AS score, MAX(primary_hit) AS primary_hit, MAX(secondary_hit) AS secondary_hit
    FROM (${scans.join(' UNION ALL ')}) GROUP BY hit
    ${required.length ? 'HAVING ' + required.join(' AND ') : ''}`
  function explanation(primary: number, secondary: number): string {
    const matches = [primary, secondary].flatMap((strength, i) => strength ? [
      (i ? 'secondary' : 'primary') + ' ' + (strength === 2 ? 'literal' : channels[i]?.expanded?.reason),
    ] : [])
    return 'Local lexical match: ' + matches.join(', ') + '.'
  }
  return { sql, params, explanation }
}
