import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prepareProtectedReview,passesProtectedScreen} from '../dist/client.js'

const hash=n=>'sha256:'+String(n).padStart(64,'0')
const tag={scope:hash(0),revision:hash(1),task:hash(2)}
const plan={...tag,origins:[3,4,5,6,7].map(hash),receiver:0,peers:[1,2],mask:'any'}
const proof={...tag,rows:100,requests:50,gains:20,losses:3}
const current=()=>({...tag,item:hash(8)})
const query={...current(),original:0,local:0,nearest:1,support:3}
const read=(source,view)=>({...current(),source,view,answer:2})
const never=()=>assert.fail('unexpected vote read')
test('a changed local answer is always retained without extra disclosure',()=>{
  for(let original=0;original<4;original++) for(let local=0;local<4;local++) if(original!==local) {
    const p=prepareProtectedReview(plan,proof)
    assert.deepEqual(p.decide({...query,original,local},current,never),{answer:local,reason:'preserved',reads:0})
  }
})
test('a failed screen or a strong local neighborhood skips both reads',()=>{
  assert.equal(prepareProtectedReview(plan,{...proof,gains:5}).decide(query,current,never).reason,'unconfirmed')
  assert.equal(prepareProtectedReview({...plan,mask:'uncertain'},proof).decide({...query,support:4},current,never).reason,'filtered')
  assert.throws(()=>passesProtectedScreen({...proof,losses:40}))
  assert.throws(()=>prepareProtectedReview(plan,{...proof,revision:hash(9)}))
  assert.throws(()=>prepareProtectedReview({...plan,peers:[0,2]},proof))
})
test('independent receipts must agree, stay authorized and be consumed once',()=>{
  const p=prepareProtectedReview(plan,proof)
  assert.equal(p.decide(query,current,read).answer,2)
  assert.throws(()=>p.decide(query,current,never))
  const q=prepareProtectedReview(plan,proof)
  assert.equal(q.decide(query,current,(s,v)=>({...read(s,v),answer:s})).answer,0)
  const r=prepareProtectedReview(plan,proof)
  let calls=0
  assert.throws(()=>r.decide(query,current,(s,v)=>{calls++;r.retire();return read(s,v)}))
  assert.equal(calls,1)
  assert.throws(()=>prepareProtectedReview(plan,proof).decide(query,current,(s,v)=>({...read(s,v),source:0})))
})
test('integer admission matches the sample variance for all small count vectors',()=>{
  for(let n=2;n<=14;n++) for(let k=0;k<=n;k++) for(let g=0;g<=k;g++) for(let l=0;l<=k-g;l++) {
    const xs=Array.from({length:n},(_,j)=>j<g?997.75:j<g+l?-1502.25:j<k?-2.25:0)
    const m=xs.reduce((a,b)=>a+b)/n
    const se=Math.sqrt(xs.reduce((a,x)=>a+(x-m)**2,0)/(n*(n-1)))
    assert.equal(passesProtectedScreen({...tag,rows:n,requests:k,gains:g,losses:l}),m-se>10)
  }
})
