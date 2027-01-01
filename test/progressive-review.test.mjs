import {test} from 'node:test'
import assert from 'node:assert/strict'
import {encodeReviewFragment,prepareProgressiveReview,prepareLocalViewRouting} from '../dist/client.js'

const key=i=>'sha256:'+String(i).padStart(64,'0')
const scope={scope:key(0),task:key(1),classes:key(2),revision:key(3)}
const item={...scope,item:key(4)}
const [receiver,...peers]=[0,1,2].map(method=>({origin:key(method+5),method}))
const plan=(mode,size=2)=>({...item,size,mode,receiver,peers})
const local=units=>({...item,...receiver,units})
const active=()=>item
const read=rows=>(p,op)=>({...item,...p,op,payload:encodeReviewFragment(rows[p.method-1],op)})
function replay(mode,x,u,v) {
  return prepareProgressiveReview(plan(mode,x.length)).decide(local(x),active,read([u,v]))
}

test('coarse agreement stops before contacting the second source and silence has no reads',()=>{
  const x=[3900,196]
  const result=replay('progressive',x,x,[0,4096])
  assert.deepEqual(result.path,[1])
  assert.equal(result.answer,0)
  assert.equal(result.bytes,2)
  const quiet=prepareProgressiveReview(plan('silent')).decide(local(x),active,()=>assert.fail())
  assert.equal(quiet.contacts+quiet.bytes,0)
  assert.equal(quiet.answer,0)
})

test('strict override and deterministic top ties survive coarse and full reads',()=>{
  for(const mode of ['full','serial','progressive']) {
    const x=[3600,496,0]
    const u=[0,0,4096]
    assert.equal(replay(mode,x,u,[0,0,4096]).answer,2)
    assert.equal(replay(mode,[0,0,4096],[4096,0,0],[0,4096,0]).answer,2)
    assert.equal(replay(mode,[1200,1200,1696],[4096,0,0],[0,4096,0]).answer,0)
    assert.equal(replay(mode,[2500,1000,596],[700,1749,1647],[0,2051,2045]).answer,0)
    assert.equal(replay(mode,[2500,1000,596],[700,1749,1647],[0,2052,2044]).answer,1)
  }
})

test('encoded review agrees with a raw full-vector oracle across sizes and refinement paths',()=>{
  let seed=13831
  const random=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed}
  const seen=new Set()
  for(const k of [2,3,4,6,13,25,64,256]) for(let i=0;i<(k<26?120:3);i++) {
    const make=()=>{
      const a=[0,...Array.from({length:k-1},()=>random()%4097).sort((a,b)=>a-b),4096]
      return a.slice(1).map((v,j)=>v-a[j])
    }
    const x=make(),u=make(),v=make()
    const scores=x.map((a,j)=>a+u[j]+v[j])
    const o=x.indexOf(Math.max(...x)),t=scores.indexOf(Math.max(...scores))
    const expected=scores[t]*2>scores[o]*3?t:o
    for(const mode of ['progressive','serial','full']) {
      const r=replay(mode,x,u,v)
      if(mode==='progressive') seen.add(r.path.length)
      assert.equal(r.answer,expected)
    }
  }
  assert.deepEqual([...seen].sort(),[1,2,3,4])
})

test('revoked, malformed, replayed and wrong-scope fragments close the item',()=>{
  const x=[2048,2048]
  const r=read([x,x])
  for(const override of [{item:key(88)},{origin:key(88)},{revision:key(88)},{op:0},
    {payload:new Uint8Array([255])},{payload:new Uint8Array([0])},{payload:new Uint8Array()}]) {
    const p=prepareProgressiveReview(plan('progressive'))
    assert.throws(()=>p.decide(local(x),active,(s,o)=>({...r(s,o),...override})))
    assert.throws(()=>p.decide(local(x),active,r))
  }
  const q=prepareProgressiveReview(plan('progressive'))
  assert.throws(()=>q.decide(local(x),active,(s,o)=>{q.retire();return r(s,o)}))
  assert.throws(()=>prepareProgressiveReview({...plan('progressive'),peers:[receiver,peers[0]]}))
  assert.throws(()=>prepareProgressiveReview(plan('silent')).decide(local(x),()=>null,r))
  assert.throws(()=>encodeReviewFragment([4000,1],1))
  assert.throws(()=>encodeReviewFragment(x,4))
})

test('local history can reverse the chosen pair and reject a harmful recommendation',()=>{
  const x=[2304,1792],y=[1792,2304],a=[4000,96],b=[96,4000]
  const roster=[...peers,{origin:key(8),method:0}]
  const cases=Array.from({length:22},(_,i)=>i<11?
    {item:key(50+i),truth:1,local:x,others:[b,b,a]}:
    {item:key(50+i),truth:0,local:y,others:[b,a,a]})
  const config={...scope,size:2,receiver,peers:roster,cases}
  const f=prepareLocalViewRouting(config)
  assert.deepEqual(f.route(local(x)).peers.map(p=>p.origin).sort(),[key(6),key(7)])
  assert.deepEqual(f.route(local(y)).peers.map(p=>p.origin).sort(),[key(7),key(8)])
  assert.equal(f.route(local(y)).reason,'expected_gain')
  const g=prepareLocalViewRouting({...config,cases:cases.slice(0,11).map(c=>({...c,truth:0}))})
  assert.equal(g.route(local(x)).reason,'below_cost')
  assert.throws(()=>f.route({...local(x),item:key(50)}))
  assert.throws(()=>f.route({...local(x),revision:key(70)}))
  assert.throws(()=>prepareLocalViewRouting({...config,cases:[cases[1],cases[1]]}))
  f.retire()
  assert.throws(()=>f.route(local(x)))
})
