import assert from 'node:assert/strict'
import {hash,hosts} from './design.mjs'

export function packets(past){
  const out=[]
  for(const [owner] of hosts.entries()){
    const rows=past.filter(r=>r.node===owner)
    for(let i=0;i<rows.length;i+=21){
      const triples=rows.slice(i,i+21).map(r=>[r.id,r.guess,r.gold])
      const payload='Intent review. Training row, prediction (-1 if invalid), verified category. '+
        triples.map(([id,a,b])=>id+':'+a+'>'+b).join(' | ')
      out.push({id:hash([owner,triples]),payload})
    }
  }
  return out
}

// A receipt binds the exact public rows to the choices read back from AEN.
// Do not use the local training labels to silently fill missing values.
export function unpack(past,receipts){
  const chunks=packets(past)
  assert.equal(receipts.length,chunks.length)
  const book=new Map(receipts.map(r=>[r.id,r]))
  const received=new Map()
  for(const {id,payload} of chunks){
    const r=book.get(id)
    assert.ok(r?.advice===payload&&r.level==='H0'&&r.revision===1&&r.experienceId)
    assert.match(r.digest,/^(sha256:)?[a-f0-9]{64}$/)
    assert.match(r.recipeHash,/^[a-f0-9]{64}$/)
    for(const [,key,a,b] of r.advice.matchAll(/(\d+):(-?\d+)>(\d+)/g)){
      assert.ok(!received.has(+key))
      received.set(+key,{guess:+a,gold:+b})
    }
  }
  assert.equal(received.size,770)
  return past.map(({id,node,text})=>{
    assert.ok(received.has(id))
    return {id,node,text,...received.get(id)}
  })
}
