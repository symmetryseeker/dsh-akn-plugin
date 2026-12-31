import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {CertifiedWeightedReview} from '../../../dist/client.js'

const file = name => new URL(name,import.meta.url)
const text = name => readFileSync(file(name),'utf8').replaceAll('\r\n','\n')
const sha = s => createHash('sha256').update(s).digest('hex')
const id = x => 'sha256:'+sha(JSON.stringify(x))
const lock = JSON.parse(text('inputs.json'))
for (const [name,digest] of Object.entries(lock)) assert.equal(sha(text(name)),digest)
if (process.argv[2] === '--verify') {
  console.log('Verified classifier, read policy and archived H paths.')
  process.exit(0)
}

const ledger = JSON.parse(text('../judgments/partitions.json'))
const origins = JSON.parse(text('../judgments/inputs.json')).data.models.map(m => id(['origin',m]))
const tiers = origins.map(() => [[1,1],[1,1]])
for (const [,votes,mask,,gold] of ledger.calibration) {
  votes.forEach((v,i) => tiers[i][(mask>>i)&1][Number(v === gold)]++)
}
const fullPaths = new Map()
for (const raw of text('../judgments/pools.csv').trimEnd().split('\n').slice(1)) {
  const [src,receiver,arm,n,,,,,,,,,digest] = raw.split(',')
  if (arm === 'H') fullPaths.set(src+'/'+receiver,{n:Number(n),digest})
}
assert.equal(fullPaths.size,175)

function review(row,src,t,receiver,order) {
  const [options,votes,mask] = row
  const scope = id(['aen63',src,t,receiver,order,lock['../judgments/partitions.json']])
  const roster = tiers.map((bands,i) => ({
    origin:origins[i], weights:bands.map(([wrong,hit]) =>
      Math.round(1e6*Math.max(0,Math.log((options-1)*hit/wrong)))),
  }))
  const run = new CertifiedWeightedReview({
    scope,receiver,localTier:(mask>>receiver)&1,options,roster,
    limit:4,fullAudit:t%4 === 0,order,margin:405465,
  })
  // Only this adapter knows the global agreement IDs. Reveal equality with
  // already fetched slots only after a request. No held-out label is needed.
  const seen = new Map([[receiver,votes[receiver]]])
  const trace = []
  let step = run.step(scope)
  while (step.kind === 'read') {
    const i = step.slot
    assert.ok(!seen.has(i))
    const value = votes[i]
    const sameAs = [...seen].find(([,v]) => v === value)?.[0] ?? null
    seen.set(i,value)
    trace.push(i)
    step = run.step(scope,{scope,slot:i,tier:(mask>>i)&1,sameAs})
  }
  assert.equal(step.kind,'decided')
  assert.ok(seen.has(step.reference))
  if (t%4 === 0) assert.equal(trace.length,4)
  return {answer:seen.get(step.reference),trace}
}

const header = 'source,order,receiver,n,full_audit,r0,r1,r2,r3,r4,reads,unique_union,choices_sha256,requests_sha256'
const out = [header]
for (const [src,stream] of Object.entries(ledger.heldout)) {
  for (const order of ['max_weight','roster']) {
    const stats = origins.map(() => ({hist:[0,0,0,0,0],reads:0,path:'',requests:''}))
    let union = 0
    for (const [t,row] of stream.entries()) {
      const used = new Set()
      for (const [i,s] of stats.entries()) {
        const {answer,trace} = review(row,src,t,i,order)
        s.hist[trace.length]++
        s.reads += trace.length
        s.path += answer
        s.requests += trace.join('')+'|'
        for (const slot of trace) used.add(slot)
      }
      union += used.size
    }
    for (const [i,s] of stats.entries()) {
      const n = stream.length, digest = sha(s.path)
      assert.deepEqual(fullPaths.get(src+'/'+i),{n,digest})
      // The union is per source and order, never summed over receivers.
      out.push([src,order,i,n,Math.ceil(n/4),...s.hist,s.reads,union,digest,sha(s.requests)].join(','))
    }
  }
}
assert.equal(out.length,351)
const csv = out.join('\n')+'\n'
if (process.argv[2] === '--write') writeFileSync(file('reads.csv'),csv,{flag:'wx'})
else {
  assert.equal(process.argv[2],'--check')
  assert.equal(text('reads.csv'),csv)
}
console.log('Both orders match the 175 original H answer sequences.')
