// Export only the decisions, scoped facts and public instance keys needed for routing.
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { hash, models, panelHash } from '../transfer/design.mjs'
const root = process.argv[2] ?? '.work/study07'
const raw = f => readFileSync(root + '/' + f, 'utf8').replaceAll('\r\n', '\n')
const read = f => JSON.parse(raw(f))
const rows = raw('diagnostic.csv').trim().split('\n').slice(1).map(s => s.split(','))
const responses = raw('diagnostic.jsonl').trim().split('\n').map(JSON.parse)
const audit = read('diagnostic-audit.json')
const network = read('network.json')
assert.equal(hash(raw('panel.json')), panelHash)
assert.equal(hash(network), audit.network)
assert.equal(hash(responses), audit.calls)
assert.equal(hash(raw('diagnostic.csv')), audit.scores)
const panel = read('panel.json').map(t => {
  const { scope, repo } = t
  const facts = network.networks.find(n => n.scope === scope).nodes[0].facts.map(x => {
    const peer = String(models.indexOf(x.origin))
    assert.ok(x.verified && !x.withdrawn && peer !== '-1' && x.scope === scope)
    assert.equal(x.value, t.queues['ABCD'.indexOf(x.subject)])
    return { peer, subject: x.subject, value: x.value, evidence: x.evidence, digest: x.digest }
  })
  const tickets = t.batches.flat().flatMap(x => {
    const rs = rows.filter(r => r[1] === scope && r[2] === x.id && r[4] === 'local')
    if (!rs.length) return []
    assert.equal(rs.length, 4)
    const answers = models.map((m, i) => {
      const id = rs.find(r => Number(r[3]) === i)[5]
      const output = responses.find(r => r.id === id)
      assert.equal(output.model, m)
      return output.component
    })
    return [{ item: x.id, target: 'ABCD'[x.component], answers }]
  })
  assert.equal(tickets.length, 4)
  return { repo, scope, facts, tickets }
})
writeFileSync(new URL('panel.json', import.meta.url), JSON.stringify(panel, null, 2) + '\n')
console.log('Exported', panel.length, 'partitions')
