// Independent rebuild from the four public archives. No Python, npm packages or AEN store.
// --inputs-only checks split integrity without generating predictions or reading the forecast.
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

const read = name => readFileSync(new URL(name,import.meta.url))
const sha = value => createHash('sha256').update(value).digest('hex')
const inputs = JSON.parse(read('inputs.json'))
function archive(name) {
  const data = readFileSync(join('.work/study51',name))
  assert.equal(sha(data), inputs.upstream[name])
  return gunzipSync(data)
}
const train = archive('train-images-idx3-ubyte.gz').subarray(16)
const trainY = archive('train-labels-idx1-ubyte.gz').subarray(8)
const test = archive('t10k-images-idx3-ubyte.gz').subarray(16)
const testY = archive('t10k-labels-idx1-ubyte.gz').subarray(8)
const pixels = (data,i) => data.subarray(784*i,784*i+784)
const total = x => x.reduce((a,b)=>a+b,0)
const list = (n,f) => Array.from({length:n},(_,i)=>f(i))
const gray = list(4000,i=>total(pixels(train,i))).sort((a,b)=>a-b)
const cuts = [gray[1000],gray[2000],gray[3000]]
assert.deepEqual(cuts, inputs.cuts)
const seen = new Set(list(4000,i=>sha(pixels(train,i))))
function partition(data,name,start) {
  const streams = [[],[],[],[]]
  for (let j=start; j<data.length/784; j++) {
    const x = pixels(data,j), id = sha(x)
    if (seen.has(id)) continue
    seen.add(id)
    const v = total(x)
    streams[cuts.filter(c=>c<=v).length].push({id:j,key:sha('aen51/'+name+'/'+j)})
  }
  return streams.map(arr=>arr.sort((a,b)=>a.key<b.key?-1:1).map(r=>r.id))
}
const h = partition(train,'train',4000)
const q = partition(test,'test',0)
assert.equal(seen.size,inputs.uniquePixels)
assert.deepEqual(h.map(a=>a.length),inputs.trainAvailable)
assert.deepEqual(q.map(a=>a.length),inputs.testAvailable)
const blocks = list(100,i=>({
  train:h.map(s=>s.slice(96*i,96*i+64)),
  cal:h.flatMap(s=>s.slice(96*i+64,96*i+96)),
  query:q.flatMap(s=>s.slice(20*i,20*i+20))
}))
for (const [field,key] of [['train','history'],['cal','cal'],['query','query']]) {
  const hash = createHash('sha256')
  for (const pool of blocks) for (const index of pool[field].flat()) {
    if (field==='query') hash.update(pixels(test,index))
    else hash.update(pixels(train,index)).update(trainY.subarray(index,index+1))
  }
  assert.equal(hash.digest('hex'),inputs[key+'SHA256'])
}
const targetBytes = Buffer.from(blocks.flatMap(pool=>pool.query.map(j=>testY[j])))
assert.equal(sha(targetBytes),inputs.targetSHA256)
console.log('Upstream split and target commitment verified')
if (process.argv.includes('--inputs-only')) process.exit(0)

// Recompute answers from public training labels directly, bypassing the transport layer.
const ex = JSON.parse(read('exchange.json'))
assert.equal(sha(Buffer.from(blocks.flatMap(pool=>
  pool.train.flatMap(s=>s.slice(32).map(j=>trainY[j]))))),ex.verified)
function features(data,j) {
  const x = pixels(data,j), out = new Int32Array(196)
  for (let k=0;k<784;k++) out[(Math.floor(k/56)*14)+Math.floor((k%28)/2)] += x[k]
  return out
}
function classifier(ids,kind) {
  const samples = ids.map(i=>({x:features(train,i),y:trainY[i]}))
  let ref = samples
  if (kind===0) {
    ref = []
    for (let y=0; y<10; y++) {
      const rows = samples.filter(r=>r.y===y)
      if (!rows.length) continue
      const x = Int32Array.from(list(196,j=>Math.round(total(rows.map(r=>r.x[j]))/rows.length)))
      ref.push({x,y})
    }
  }
  return q => {
    const rank = ref.map(({x,y},index)=>{
      let d = 0
      for (let k=0;k<196;k++) {
        const v = q[k]-x[k]
        d += kind===3 ? Math.abs(v) : v*v
      }
      return {d,y,index}
    }).sort((a,b)=>a.d-b.d || a.index-b.index)
    if (kind===3 || kind===0) return rank[0].y
    const votes = Array(10).fill(0)
    for (const {d,y} of rank.slice(0,kind===1?5:7))
      votes[y] += kind===1 ? 1 : Math.floor(1e12/(10000+d))
    return rank.find(row=>votes[row.y]===Math.max(...votes)).y
  }
}
const expectedCal = gunzipSync(read('cal.gz')), expectedTest = gunzipSync(read('test.gz'))
let c=0, t=0
for (const [i,pool] of blocks.entries()) {
  const order = [0,1,2,3].map(s=>({s,k:sha('aen51/assign/'+i+'/'+s)})).sort((a,b)=>a.k<b.k?-1:1)
  for (const [kind,{s}] of order.entries()) {
    const base = pool.train[s].slice(0,32)
    const mixed = list(32,k=>pool.train[(s+1+k%3)%4][32+Math.floor(k/3)])
    const models = [base,pool.train[s],base.concat(mixed)].map(ids=>classifier(ids,kind))
    for (const id of pool.cal) {
      const x = features(train,id)
      for (const predict of models) assert.equal(predict(x),expectedCal[c++])
      assert.equal(trainY[id],expectedCal[c++])
    }
    for (const id of pool.query) {
      const x = features(test,id)
      for (const predict of models) assert.equal(predict(x),expectedTest[t++])
    }
  }
}
assert.equal(c,400*128*4)
assert.equal(t,400*80*3)
console.log('All 249600 individual predictions and all calibration labels reproduced from IDX')
