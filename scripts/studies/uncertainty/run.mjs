import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {auditUncertaintyReview} from '../../../packages/evaluation/src/uncertainty.ts'

const url=file=>new URL(file,import.meta.url)
const read=file=>readFileSync(url(file),'utf8').replaceAll('\r\n','\n')
const cells=[
  'ego_depletion/haiku/endorse','ego_depletion/haiku/reject',
  'pandas/opus/endorse','pandas/sonnet/endorse',
  'scitat_a/gpt61/endorse','scitat_a/opus/endorse','scitat_a/sonnet/endorse',
]
const orders=Array.from({length:24},(_,i)=>String(i+1))
const rows=new Map(), digests=new Set()
const [header,...lines]=read('counts.csv').trimEnd().split('\n')
assert.equal(header,'topic,model,fixed,order,arm,endorse,reject,uncertain,tokens,sha256')
for(const line of lines){
  const fields=line.split(',')
  assert.equal(fields.length,10)
  const [topic,model,fixed,order,arm,e,r,u,t,digest]=fields
  const key=[topic,model,fixed,order,arm].join('/')
  assert(!rows.has(key)&&!digests.has(digest)&&/^[0-9a-f]{64}$/.test(digest))
  for(const v of [e,r,u,...(t===''?[]:[t])]) assert(/^\d+$/.test(v)&&Number.isSafeInteger(+v))
  assert.equal(+e + +r + +u,10)
  rows.set(key,{endorse:+e,reject:+r,uncertain:+u,tokens:t===''?null:+t})
  digests.add(digest)
}
assert.equal(rows.size,336)
const sum=list=>list.includes(null)?null:list.reduce((a,b)=>a+b,0)
function difference(a,b){return a===null||b===null?null:a-b}
function describe(values){
  if(values.includes(null)) return null
  return {total:sum(values),range:[Math.min(...values),Math.max(...values)],
    higher:values.filter(v=>v>0).length,equal:values.filter(v=>v===0).length,lower:values.filter(v=>v<0).length}
}
const totals=arm=>Object.fromEntries(['endorse','reject','uncertain','tokens'].map(k=>[k,sum(arm.map(r=>r[k]))]))
const labels=row=>({correct:row.reject,wrong:row.endorse,unresolved:row.uncertain})
const caps=Array.from({length:11},(_,i)=>i)
const results=cells.map(cell=>{
  const get=arm=>orders.map(order=>{
    const row=rows.get([cell,order,arm].join('/'))
    assert(row,'incomplete roster')
    return row
  })
  const a=get('omit'), b=get('save')
  const omit=totals(a),save=totals(b)
  const delta=Object.fromEntries(Object.keys(omit).map(k=>[k,describe(b.map((r,i)=>difference(r[k],a[i][k])))]))
  const base={cell,omit,save,delta}
  if(cell.startsWith('pandas/')) return base
  const pairs=orders.map((block,i)=>({block,baseline:labels(a[i]),candidate:labels(b[i])}))
  const all=caps.map(reviewLimitPerBlock=>auditUncertaintyReview({blocks:orders,pairs,minimumGainBps:200,reviewLimitPerBlock}))
  return {...base,observed:all[0].observed,hypothetical:all.map(r=>r.hypothetical)}
})
const labelled=results.filter(r=>r.observed)
const common=caps.map(cap=>({cap,commonAccuracyPct:labelled[0].hypothetical[cap].commonAccuracyPct
  .filter(q=>labelled.every(r=>r.hypothetical[cap].commonAccuracyPct.includes(q)))}))
const out=JSON.stringify({minimumGainBps:200,common,results},null,2)+'\n'
if(process.argv.includes('--check')) assert.equal(out,read('summary.json'),'stale replay')
else writeFileSync(url('summary.json'),out)
for(const r of results){
  const show=({endorse:e,reject:c,uncertain:u,tokens:t})=>[e,c,u,t].join('/')
  console.log(r.cell,show(r.omit),'->',show(r.save),r.delta.tokens?.total)
  if(r.observed) for(const k of [0,2,10]){
    const h=r.hypothetical[k], q=h.commonAccuracyPct
    console.log('cap',k,'reviews',h.baselineReviews,h.candidateReviews,'feasible',q.length?[q[0],q.at(-1)]:'none','perfect delta',h.perfect.deltaCorrect)
  }
}
