import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prepareTokenReview} from '../dist/client.js'

const id=x=>'sha256:'+String(x).padStart(64,'0')
const scope=id(7)
const plan=(mode='coordinate',weights=[1,1,1,1,1])=>({
  mode,scope,task:id(6),order:[0,1,2,3,4],origins:[0,1,2,3,4].map(id),weights,
})
const words=x=>[0,1].filter(i=>x&(1<<i))
function read(p,sets) {
  const review=prepareTokenReview(p)
  let result=review.advance(scope,null)
  while (result.request) {
    const r=result.request
    result=review.advance(scope,{...r,tokens:sets[r.index]})
  }
  assert.throws(()=>review.advance(scope,null))
  return result
}

test('word-wise and identical-set certificates match exhaustive full selection and respect ties',()=>{
  for (const weights of [[1,1,1,1,1],[4,3,2,2,1],[1,2,3,2,2],[8,1,1,1,1]]) {
    const completions=new Map()
    const rows=[]
    for (let i=0;i<4**5;i++) {
      const sets=weights.map((_,j)=>words(i>>2*j))
      const loss=sets.map(x=>sets.reduce((s,y,j)=>s+weights[j]*[0,1].filter(
        bit=>x.includes(bit)!==y.includes(bit)).length,0))
      const winner=loss.indexOf(Math.min(...loss))
      for (let n=1;n<=5;n++) {
        const key=JSON.stringify(sets.slice(0,n))
        if (!completions.has(key)) completions.set(key,new Set())
        completions.get(key).add(winner)
      }
      rows.push({sets,winner})
    }
    for (const {sets,winner} of rows) {
      const full=read(plan('all',weights),sets)
      const same=read(plan('identical',weights),sets)
      const cert=read(plan('coordinate',weights),sets)
      for(const result of [full,same,cert]) assert.equal(result.selected,winner)
      assert.ok(cert.reads<=same.reads && same.reads<=5)
      const first=[1,2,3,4,5].find(n=>completions.get(JSON.stringify(sets.slice(0,n))).size===1)
      assert.equal(cert.reads,first)
    }
  }
})

test('nonidentical answers can certify a choice, an earlier tied rival cannot be ignored',()=>{
  const sets=[[3],[3,4],[3,5],[3],[4]]
  assert.deepEqual(read(plan(),sets),{request:null,selected:0,reads:4})
  assert.equal(read(plan('identical'),sets).reads,5)
  const r=read(plan('coordinate',[1,2,1,1,1]),[[1],[2],[2],[1],[1]])
  assert.equal(r.selected,0)
  assert.equal(r.reads,5)
})

test('stale, duplicated, crossed or grade-bearing token receipts retire the review',()=>{
  for(const patch of [{weights:[1,1,1,1,0]},{order:[0,1,2,3,3]},{origins:Array(5).fill(id(0))}])
    assert.throws(()=>prepareTokenReview({...plan(),...patch}))
  for(const patch of [{scope:id(9)},{index:1},{origin:id(2)},{task:id(2)},{tokens:[0,0]},
    {grade:0},{tokens:[-1]},{tokens:[65536]}]) {
    const p=prepareTokenReview(plan())
    const {request}=p.advance(scope,null)
    assert.throws(()=>p.advance(scope,{...request,tokens:[],...patch}))
    assert.throws(()=>p.advance(scope,{...request,tokens:[]}))
  }
  const p=prepareTokenReview(plan())
  assert.throws(()=>p.advance(null,null))
  assert.throws(()=>p.advance(scope,null))
  const q=prepareTokenReview(plan())
  q.retire()
  assert.throws(()=>q.advance(scope,null))
})
