// Rebuild each choice from individual observations, independently of Python bitsets.
// Treat the frozen development weights and the exploratory graph as inputs.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const read = name => readFileSync(new URL(name, import.meta.url))
const json = name => JSON.parse(read(name))
const csv = name => read(name).toString().trim().split(/\r?\n/).slice(1)
const hash = x => createHash('sha256').update(x).digest()
const range = n => Array.from({ length: n }, (_, j) => j)
const sort = (keys, prefix) => keys.map(k => [hash(prefix + k), k])
  .sort(([a], [b]) => Buffer.compare(a, b)).map(([, k]) => k)
const meta = json('source.json'), weights = json('weights.json')
const reference = [json('summary.json'), json('sources.json')]
const raw = read('outcomes.bin')
assert.equal(hash(raw).toString('hex'), meta.sha256)
const subjects = sort(Object.keys(meta.subjects), 'aen35/dev/')
assert.deepEqual(subjects.slice(0, 12), weights.development)
assert.deepEqual(subjects.slice(12), reference[0].subjects)
const models = range(15), templates = range(100)
const families = [0,1,1,1,1,1,2,0,0,0,2,2,2,3,3]
const count = range(256).map(x => x.toString(2).replaceAll('0','').length)
const panel = {}
let pos = 0
for (const [name, n] of Object.entries(meta.subjects)) {
  const size = Math.ceil(n/8)
  panel[name] = models.map(() => templates.map(() => raw.subarray(pos, pos += size)))
}
assert.equal(pos, raw.length)
const prior = models.map(i => templates.map(t => weights.development.reduce((a, s) =>
  a + panel[s][i][t].reduce((n, x) => n + count[x], 0) / meta.subjects[s], 0) / 12))
const best = score => {
  let winner = 0, high = score(0)
  for (let t = 1; t < 100; t++) {
    const v = score(t)
    if (v > high + 1e-12) { winner = t; high = v }
  }
  return winner
}
const pairs = [[[1,0],[3,2]], [[2,0],[2,1],[4,0],[4,1],[4,5]]]
const ledgers = [csv('paired.csv'), csv('sources.csv')]
const outputs = pairs.map(() => createHash('sha256'))
const sum = (row, ids) => ids.reduce((n, j) => n + ((row[j >> 3] >> (j & 7)) & 1), 0)
const trials = range(32)
let index = 0
for (const s of subjects.slice(12)) {
  const n = meta.subjects[s], matrix = panel[s]
  const tallies = [14,16].map(k => models.map(() => Array(k).fill(0)))
  for (const r of trials) {
    const order = sort(range(n), 'aen35/'+s+'/'+r+'/')
    const history = order.slice(0,60), held = order.slice(60)
    const local = matrix.map((rows, i) => rows.map(row => sum(row, history.slice(4*i,4*i+4))))
    const offsets = models.map(i => 1 + Number(BigInt('0x'+hash('aen35/shuffle/'+s+'/'+r+'/'+i).toString('hex')) % 99n))
    const mask = Buffer.alloc(Math.ceil(n/8))
    for (const j of held) mask[j >> 3] |= 1 << (j & 7)
    for (const i of models) {
      const name = meta.models[i], peers = models.filter(j => j !== i)
      const outside = peers.filter(j => families[j] !== families[i])
      const L = local[i], A = prior[i]
      const pool = (t, ids) => ids.reduce((v, j) => v + local[j][t], 0)
      const P = templates.map(t => pool(t, peers))
      const same = matrix[i].map(row => sum(row, history))
      const warm = ([l,a,p]) => best(t => l*L[t]/4 + a*A[t] + p*P[t]/56)
      const cold = (t,v) => L[t]/16 + 0.75*v
      const choices = [
        best(t => L[t]), best(t => cold(t,P[t]/56)),
        warm(weights.weights[name].private), warm(weights.weights[name].shared),
        best(t => P[t]), best(t => A[t]), best(t => L[t]+P[t]),
        best(t => cold(t,pool(t,outside)/(4*outside.length))),
        best(t => cold(t,peers.reduce((z,j) => z+local[j][(t+offsets[j])%100],0)/56))
      ]
      const graph = reference[1].graph[name]
      const alternate = [
        ...choices.slice(0,2), best(t => cold(t,(same[t]-L[t])/56)), best(t => same[t]),
        best(t => cold(t,pool(t,graph)/12)),
        best(t => cold(t,pool(t,[1,2,3].map(x => (i+x)%15))/12))
      ]
      for (const [k,actions] of [choices,alternate].entries()) {
        outputs[k].update(Buffer.from(actions))
        const values = tallies[k][i]
        const selected = actions.map(t => matrix[i][t])
        for (let b=0; b<mask.length; b++) {
          let c = 0
          for (const row of selected) values[c++] += count[row[b] & mask[b]]
          if (k === 0) {
            for (const row of matrix[i]) values[c] += count[row[b] & mask[b]]
            c++
          }
          for (const [a, d] of pairs[k]) {
            const x = selected[a][b], y = selected[d][b]
            values[c++] += count[x & ~y & mask[b]]
            values[c++] += count[y & ~x & mask[b]]
          }
          assert.equal(c,values.length)
        }
      }
    }
  }
  for (const i of models) {
    for (const [k,perModel] of tallies.entries()) {
      assert.equal([s,i,32*(n-60),...perModel[i]].join(','),ledgers[k][index])
    }
    index++
  }
}
for (const k of [0,1]) {
  assert.equal(index,ledgers[k].length)
  assert.equal(outputs[k].digest('hex'),reference[k].fingerprint)
}
console.log('Verified '+index+' paired rows per study and all '+(index*32*15)+' template choices.')
