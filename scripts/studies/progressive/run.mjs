import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {encodeReviewFragment,prepareLocalViewRouting,prepareProgressiveReview} from '../../../dist/client.js'

const path=n=>new URL(n,import.meta.url)
const text=n=>readFileSync(path(n),'utf8').replaceAll('\r\n','\n')
const sha=x=>createHash('sha256').update(x).digest('hex')
const key=x=>'sha256:'+sha(JSON.stringify(x))
const pins=JSON.parse(text('pins.json'))
for(const [f,h] of Object.entries(pins)) assert.equal(sha(text(f)),h,f)
const flag=process.argv[2]
if(flag==='--verify') {
  console.log('Verified study 83 source, protocol and panel digests')
  process.exit(0)
}
assert.ok(['--freeze','--check'].includes(flag))
const datasets=JSON.parse(text('../channels/inputs.json')).datasets
const range=n=>Array.from({length:n},(_,i)=>i)
const sum=xs=>xs.reduce((a,b)=>a+b,0)
const top=v=>v.indexOf(Math.max(...v))
const brier=(v,y,scale=1)=>sum(v.map((q,j)=>(q-(y===j?4096*scale:0))**2))
function pool(local,a,b) {
  const scores=local.map((x,i)=>x+a[i]+b[i])
  const o=top(local),w=top(scores)
  return 2*scores[w]>3*scores[o]?w:o
}
function evaluate(t,calibration,messages) {
  const {name,classes:size,groups,counts:[,n,h]}=t
  const N=groups.length,views=range(N)
  assert.equal(calibration.length,n)
  assert.equal(messages.length,n+h)
  const tag={scope:key(pins),revision:key(t),task:key(name),classes:'sha256:'+t.dictionary}
  const sources=views.map(i=>{
    const errors=range(3).map(m=>sum(calibration.map((y,j)=>brier(messages[j][i][m],y))))
    return {origin:key([name,i]),method:errors.indexOf(Math.min(...errors))}
  })
  const data=messages.map(row=>sources.map((s,i)=>row[i][s.method]))
  const history=data.slice(0,n)
  const single=views.map(i=>sum(history.map((r,j)=>brier(r[i],calibration[j]))))
  const flows=createHash('sha256')
  const items=range(n+h).map(i=>key([name,i]))
  const cases=views.map(i=>{
    const receiver=sources[i]
    const allowed=views.filter(a=>a!==i)
    const pairs=allowed.flatMap(a=>allowed.filter(b=>b>a).map(b=>[a,b]))
    const T=[...allowed].sort((a,b)=>single[a]-single[b]).slice(0,2)
    const risks=pairs.map(([a,b])=>sum(history.map((r,j)=>
      brier(r[i].map((q,k)=>q+r[a][k]+r[b][k]),calibration[j],3))))
    const F=pairs[risks.indexOf(Math.min(...risks))]
    const gains=pairs.map(([a,b])=>sum(history.map((r,j)=>{
      const y=calibration[j],o=top(r[i]),v=pool(r[i],r[a],r[b])
      return v===o?0:v===y?1000:o===y?-1500:0
    })))
    const V=pairs[range(pairs.length).sort((a,b)=>gains[b]-gains[a]||risks[a]-risks[b])[0]]
    const router=prepareLocalViewRouting({...tag,size,receiver,peers:allowed.map(a=>sources[a]),
      cases:history.map((r,j)=>({item:items[j],truth:calibration[j],local:r[i],others:allowed.map(a=>r[a])}))})
    const rows=data.slice(n).map((r,j)=>{
      const state={...tag,item:items[n+j]}
      const local={...state,...receiver,units:r[i]}
      const {peers,value,denominator,reason}=router.route(local)
      const index=p=>sources.findIndex(x=>x.origin===p.origin)
      const D=peers.map(index)
      const paid=reason==='expected_gain'
      const score=([a,b])=>pool(r[i],r[a],r[b])
      const o=top(r[i]),d=score(D)
      const diagnostics=[]
      for(const mode of ['full','serial','progressive',...(paid?[]:['silent'])]) {
        const q=prepareProgressiveReview({...state,size,receiver,peers,mode})
        const result=q.decide(local,()=>state,(p,op)=>{
          const a=index(p)
          assert.ok(D.includes(a))
          const payload=encodeReviewFragment(r[a],op)
          flows.update(Uint8Array.of(a,op)).update(payload)
          return {...state,...p,op,payload}
        })
        assert.equal(result.answer,mode==='silent'?o:d)
        if(mode==='silent') assert.equal(result.bytes+result.contacts,0)
        else diagnostics.push([result.bytes,result.path])
        q.retire()
      }
      const personal=messages[n+j][i]
      const alternatives=[0,1,2].filter(m=>m!==receiver.method)
      const P=pool(r[i],...alternatives.map(m=>personal[m]))
      return [D,value,denominator,[o,P,score(T),score(F),score(V),d,paid?d:o,pairs.map(score)],diagnostics]
    })
    router.retire()
    return {T,F,V,rows}
  })
  return {methods:sources.map(p=>p.method),cases,digest:flows.digest('hex')}
}

const results={}
for(const t of datasets) {
  const {calibration,messages}=JSON.parse(text('../channels/panels/'+t.name+'.json'))
  results[t.name]=evaluate(t,calibration,messages.slice(0,t.counts[1]+t.counts[2]))
}
const blob=JSON.stringify({arms:'OPTFVDSR',results})+'\n'
if(flag==='--freeze') writeFileSync(path('routes.json'),blob,{flag:'wx'})
else assert.equal(text('routes.json'),blob)
console.log('Verified all question-level plans, fragments, stopping paths and final choices')
