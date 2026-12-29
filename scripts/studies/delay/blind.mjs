// Rebuild every sender, visible current snapshot and receiver directly from the
// public split without reading test labels, Python choices or an AEN database.
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

const read = name=>readFileSync(new URL(name,import.meta.url))
const spec = JSON.parse(read('inputs.json'))
const list = (n,f)=>Array.from({length:n},(_,i)=>f(i))
function input(name) {
  const b=readFileSync('.work/study53/'+name+'.bin')
  assert.equal(createHash('sha256').update(b).digest('hex'),spec[name])
  return b
}
function vectors(name) {
  const bytes=input(name)
  return list(bytes.length/1234,i=>Int32Array.from(list(617,k=>bytes.readInt16LE(i*1234+2*k))))
}
const data=vectors('history'), labels=input('classes'), queries=vectors('query')
const pred=gunzipSync(read('pred.gz')), audit=gunzipSync(read('audit.gz'))
const ledger=gunzipSync(read('messages.gz'))
function distance(x,y,mode=0) {
  let d=0
  for (let k=0;k<617;k++) {
    const v=x[k]-y[k]
    d+=mode===2?-x[k]*y[k]:mode===1?Math.abs(v):v*v
  }
  return d
}
function rank(ds) {
  return Array.from(ds.keys()).sort((a,b)=>ds[a]-ds[b] || a-b)
}
function predict(a,q,rows,y) {
  if (a===0) {
    const groups=new Map()
    rows.forEach((row,i)=>{
      const c=y[i]
      if (!groups.has(c)) groups.set(c,[])
      groups.get(c).push(row)
    })
    let best=Infinity,winner
    for (const c of Array.from(groups.keys()).sort((u,v)=>u-v)) {
      const g=groups.get(c)
      let center=g[0]
      if (g.length>1) {
        center=new Int32Array(617)
        for (const r of g) for (let j=0;j<617;j++) center[j]+=r[j]
        for (let j=0;j<617;j++) center[j]=Math.round(center[j]/g.length)
      }
      const cost=distance(q,center)
      if (cost<best) {best=cost;winner=c}
    }
    return winner
  }
  const ds=rows.map(r=>distance(q,r,a===3?1:0))
  const near=rank(ds).slice(0,a===1?5:a===2?7:1)
  const votes=Array(27).fill(0)
  for (const i of near) votes[y[i]]+=a===2?Math.floor(1e12/(10000+ds[i])):1
  return y[near.find(i=>votes[y[i]]===Math.max(...votes))]
}

let pos=0, checked=0, cursor=0, messages=0
for (const [pool,n] of spec.counts.entries()) {
  const first=200*pool
  const seed=data.slice(first,first+26)
  const y=Array.from(labels.subarray(first,first+26))
  const local=list(24,j=>first+26+j)
  const peers=[], proposed=[], verified=[]
  for (let s=0;s<3;s++) {
    const from=first+(s+1)*50, history=data.slice(from,from+26)
    for (let j=0;j<24;j++) {
      const id=from+26+j
      const winner=rank(history.map(r=>distance(data[id],r,s)))[0]
      const z=labels[from+winner]
      assert.equal(z,ledger[messages++])
      assert.equal(labels[id],ledger[messages++])
      peers.push(data[id])
      proposed.push(z)
      verified.push(labels[id])
    }
  }
  const views=list(3,s=>verified.map((c,j)=>Math.floor(j/24)===s && j%24>=6?proposed[j]:c))
  for (let a=0;a<4;a++) {
    for (let j=0;j<72;j++) if (j%24>=6)
      assert.equal(predict(a,peers[j],seed,y),audit[checked++])
    for (const q of queries.slice(cursor,cursor+n)) {
      const indices=rank(peers.map(x=>distance(q,x)))
      const privateIds=rank(local.map(i=>distance(q,data[i]))).slice(0,6).map(t=>local[t])
      function check(rows,classes) {
        assert.equal(predict(a,q,seed.concat(rows),y.concat(classes)),pred[pos++])
      }
      function network(ids,current) {
        const use=ids.slice(0,6)
        assert.equal(use.length,6)
        check(use.map(j=>peers[j]),use.map(j=>current[j]))
      }
      check([],[])
      check(privateIds.map(j=>data[j]),privateIds.map(j=>labels[j]))
      network(indices.filter(j=>j%24<6),verified)
      for (const view of views) {
        network(indices,view)
        for (let ban=0;ban<3;ban++)
          network(indices.filter(j=>j%24<6 || Math.floor(j/24)!==ban),view)
      }
    }
  }
  cursor+=n
}
assert.equal(messages,ledger.length)
assert.equal(checked,audit.length)
assert.equal(pos,pred.length)
assert.equal(cursor,queries.length)
console.log('Matched',messages/2,'sender records,',checked,'receiver checks and',pos,'predictions')
