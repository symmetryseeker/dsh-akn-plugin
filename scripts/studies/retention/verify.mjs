// Independent JS scoring. Reconstruct saved and forgone transitions from the protected rows.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
const bytes = name=>readFileSync(new URL(name,import.meta.url))
const load = name=>JSON.parse(bytes(name+'.json'))
const sha = x=>createHash('sha256').update(x).digest('hex')
const pred=gunzipSync(bytes('predictions.gz')), target=gunzipSync(bytes('labels.gz'))
const {inputs,targetSHA256}=load('inputs'),lock=load('lock')
assert.equal(sha(target),targetSHA256)
assert.equal(sha(pred),lock.predictionSHA256)
assert.equal(sha(bytes('inputs.json')),lock.inputsSHA256)
assert.equal(sha(bytes('exchange.json')),lock.exchangeSHA256)
const y=JSON.parse(target), cells=load('cells'), r=load('results')
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,[a,b].join(' != '))
const avg=xs=>xs.reduce((a,b)=>a+b,0)/xs.length
let cursor=0
const tests=['GS','GP','GR','SP'], all=[], names=Object.keys(inputs)
assert.equal(names.length,18)
assert.deepEqual(Object.keys(y),names)
const byTask={}
for(const name of names) {
  const meta=inputs[name]
  assert.equal(y[name].length,meta.test)
  for(let a=0;a<4;a++) for(const node of ['mean','five','median','weighted']) {
    let correct=0,swaps=0,fix=0,hurt=0,keep=0,saved=0,lost=0,notSwitched=0
    for(const label of y[name]) {
      const p=pred[cursor++], s=pred[cursor++], ref=pred[cursor++]
      assert.ok([p,s,ref,label].every(k=>Number.isInteger(k)&&k>=0&&k<meta.classes))
      correct+=Number(label===p)
      if(p===ref) keep++
      if(p===s) continue
      ++swaps
      if(s===label) ++fix
      if(p===label) ++hurt
      if(p===ref) {
        ++notSwitched
        if(s===label) ++lost
        if(p===label) ++saved
      }
    }
    const n=meta.test, k=swaps-notSwitched, rate=1000/n
    const raw={n,P:correct,protect:keep,Ggain:fix-lost,Gloss:hurt-saved,Gchange:k,
      Sgain:fix,Sloss:hurt,Schange:swaps}
    assert.deepEqual(cells[[name,a,node].join('/')],raw)
    const share=swaps ? k/swaps : 0
    const net=(w,l,c)=>rate*(100*w-150*l-c)/100-1
    const S=net(fix,hurt,swaps), G=net(fix-lost,hurt-saved,k), R=net(share*fix,share*hurt,k)
    const record={P_acc:100*correct/n,protect:keep*rate,saved:saved*rate,forgone:lost*rate,
      GS:rate*(1.5*saved-lost+0.01*notSwitched),GP:G,GR:G-R,SP:S}
    for(const [id,w,l,c,v] of [['S',fix,hurt,swaps,S],['G',fix-lost,hurt-saved,k,G],
      ['R',share*fix,share*hurt,k,R]]) {
      record[id+'_acc']=100*(correct+w-l)/n
      record[id+'gain']=rate*w
      record[id+'loss']=rate*l
      record[id+'change']=rate*c
      record[id+'V']=v
    }
    all.push({name,node,record})
  }
}
assert.equal(cursor,pred.length)
assert.equal(cursor/3,lock.positions)
assert.equal(Object.keys(cells).length,all.length)
function verifyGroup(group,ref) {
  const obj={}
  for(const k of Object.keys(ref)) {
    obj[k]=avg(group.map(x=>x.record[k]))
    near(obj[k],ref[k])
  }
  return obj
}
for(const name of names) byTask[name]=verifyGroup(all.filter(x=>x.name===name),r.tasks[name])
for(const [node,ref] of Object.entries(r.nodes)) verifyGroup(all.filter(x=>x.node===node),ref)
verifyGroup(all,r.overall)
// Enumerate every direction vector independently of the binomial formula.
const frequency=Array(19).fill(0)
for(let v=0;v<2**18;v++) ++frequency[v.toString(2).replaceAll('0','').length]
const p={}
for(const key of tests) {
  const xs=Object.values(byTask).map(t=>t[key]), ref=r.tests[key]
  const above=xs.filter(v=>v>10+1e-8).length
  assert.equal(ref.above10,above)
  assert.equal(ref.positive,xs.filter(v=>v>1e-8).length)
  p[key]=frequency.slice(above).reduce((a,b)=>a+b,0)/2**18
  near(ref.p,p[key])
  near(ref.mean,avg(xs))
  const deletions=xs.map((_,i)=>avg(xs.filter((x,j)=>i!==j)))
  near(ref.deletion[0],Math.min(...deletions))
  near(ref.deletion[1],Math.max(...deletions))
}
const sorted=tests.slice(1).sort((a,b)=>p[a]-p[b])
for(const key of tests) {
  let value=p[key]
  if(key!=='GS') {
    let h=0
    for(const [i,other] of sorted.entries()) {
      h=Math.min(1,Math.max(h,p[other]*(3-i)))
      if(other===key) break
    }
    near(h,r.tests[key].holm)
    value=h
  }
  const t=r.tests[key]
  assert.equal(t.pass,value<0.05&&t.mean>10&&t.deletion[0]>0)
}
console.log('Verified every decision, all 288 matched cells, pooling, deletion ranges and exact tests.')
