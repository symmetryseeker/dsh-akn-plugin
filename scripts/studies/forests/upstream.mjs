// Direct copy control. Build every prediction in Node from the public UCI file alone.
// No database, npm packages, model service, Python output labels or test scoring.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'

const read = name=>readFileSync(new URL(name,import.meta.url))
const sha = s=>createHash('sha256').update(s).digest('hex')
const list = (n,f)=>Array.from({length:n},(_,i)=>f(i))
const spec = JSON.parse(read('inputs.json'))
const raw = readFileSync('.work/study52/covtype.data.gz')
assert.equal(sha(raw),spec.source)
const dataset = gunzipSync(raw).toString('ascii').trimEnd().split(/\r?\n/)
assert.equal(dataset.length,581012)
const groups = {train:[[],[],[],[]],test:[[],[],[],[]]}
for (const [i,row] of dataset.entries()) {
  if (i>=11340 && i<15120) continue
  const role = i<11340?'train':'test'
  const region = row.split(',',14).slice(10).indexOf('1')
  groups[role][region].push({i,k:sha('aen52/'+role+'/'+i)})
}
function records(role,n,key) {
  for (const g of groups[role]) g.sort((a,b)=>a.k<b.k?-1:1)
  const rows = list(32,p=>groups[role].flatMap(g=>g.slice(p*n,(p+1)*n)
    .map(({i})=>dataset[i].slice(0,dataset[i].lastIndexOf(',')))))
  assert.equal(sha(rows.flat().join('\n')+'\n'),spec[key+'SHA256'])
  const sizes = [1000,360,60,1000,500,5000,255,255,255,5000]
  return rows.map(pool=>pool.map(r=>r.split(',').map((v,j)=>Math.round(256*Number(v)/(sizes[j]??1)))))
}
const train = records('train',12,'history')
const test = records('test',128,'query')
const y = list(32,p=>groups.train.flatMap(g=>g.slice(12*p,12*(p+1)).map(({i})=>Number(dataset[i].at(-1)))))
assert.equal(sha(Buffer.from(y.flat())),spec.classesSHA256)
assert.equal(sha(Buffer.from(y.flat().filter((_,i)=>i%12>=6))),JSON.parse(read('exchange.json')).verified)

function distance(q,x,l1=false) {
  let d = 0
  for (let i=0;i<54;i++) {
    const delta = q[i]-x[i]
    d += l1 ? Math.abs(delta) : delta**2
  }
  return d
}
function decide(model,q,ids,x,labels) {
  if (model===0) {
    let best=Infinity, winner
    for (let c=1;c<=7;c++) {
      const own=ids.filter(k=>labels[k]===c)
      if (!own.length) continue
      const center=list(54,j=>Math.round(own.reduce((s,k)=>s+x[k][j],0)/own.length))
      const d=distance(q,center)
      if (d<best) { best=d; winner=c }
    }
    return winner
  }
  const neighbors=ids.map((k,pos)=>({label:labels[k],d:distance(q,x[k],model===3),pos}))
    .sort((a,b)=>a.d-b.d || a.pos-b.pos)
  if (model===3) return neighbors[0].label
  const votes=Array(8).fill(0)
  for (const {label,d} of neighbors.slice(0,model===1?5:7))
    votes[label] += model===1 ? 1 : Math.floor(1e12/(10000+d))
  return neighbors.find(r=>votes[r.label]===Math.max(...votes)).label
}
const pred=gunzipSync(read('pred.gz')), nearest=gunzipSync(read('nearest.gz'))
const packets=list(4,s=>list(6,j=>s*12+6+j))
let cursor=0, checked=0
for (let pool=0;pool<32;pool++) {
  const owners=list(4,s=>({s,k:sha('aen52/assign/'+pool+'/'+s)})).sort((a,b)=>a.k<b.k?-1:1)
  const x=train[pool]
  const lookup=test[pool].map(q=>{
    const indices=packets.flat().map((k,i)=>({i,k,d:distance(q,x[k])}))
      .sort((a,b)=>a.d-b.d || a.i-b.i).slice(0,6)
    for (const item of indices) assert.equal(item.i,nearest[checked++])
    return indices.map(r=>r.k)
  })
  for (const [model,{s}] of owners.entries()) {
    const initial=list(6,i=>s*12+i)
    const mix=list(6,i=>packets[(s+1+i%3)%4][Math.floor(i/3)])
    for (const [j,q] of test[pool].entries()) {
      for (const add of [[],...packets,mix,lookup[j]]) {
        const guess=decide(model,q,initial.concat(add),x,y[pool])
        assert.equal(guess,pred[cursor++])
      }
    }
  }
}
assert.equal(cursor,458752)
assert.equal(cursor,pred.length)
assert.equal(checked,98304)
assert.equal(checked,nearest.length)
console.log('Verified',cursor,'predictions and',checked,'retrieval slots directly from Covertype')
