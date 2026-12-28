// Recompute the six locked contrasts from the binary archive with Node only.
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const read=f=>readFileSync(new URL(f,import.meta.url))
const data=name=>JSON.parse(read(name+'.json'))
const sha=x=>createHash('sha256').update(x).digest('hex')
const meta=data('inputs'), lock=data('lock'), summary=data('results'), counts=data('cells')
const y=gunzipSync(read('target.gz')), pred=gunzipSync(read('predictions.gz'))
assert.equal(sha(read('inputs.json')),lock.inputsSHA256)
assert.equal(sha(read('exchange.json')),lock.exchangeSHA256)
assert.equal(sha(y),meta.targetSHA256)
assert.equal(sha(pred),lock.predictionsSHA256)
assert.equal(meta.groups,160)
assert.equal(meta.counts.length,160)
assert.equal(y.length,meta.novel+meta.familiar)
assert.equal(pred.length,7*(meta.novel*4+meta.familiar))
const avg=values=>values.reduce((a,b)=>a+b,0)/values.length
function near(x,w) {
  assert.ok(Number.isFinite(x) && Number.isFinite(w) && Math.abs(x-w)<=1e-9*Math.max(Math.abs(w),1e-30),
    x+' != '+w)
}
const policies=['T','B','S','G','R']
const comparisons=['GB','ST','GS','GR','GP']
const settings=['new','home']
const zero=()=>({n:0,agree:0,correct:0,...Object.fromEntries(policies.map(name=>[name,[0,0,0]]))})
let c=0, cursor=0
const groups={new:[],home:[]}
const receivers=Object.fromEntries(settings.map(k=>[k,Array.from({length:4},()=>[])]))
function decode(n,offset) {
  const x=zero()
  x.n=n
  for(let j=offset;j<offset+n;j++) {
    const target=y[j], [p,l,t,s,d1,d2,d3]=pred.subarray(c,c+7)
    assert.ok(Math.max(p,l,t,s,d1,d2,d3,target)<62)
    c+=7
    const hit=p===target
    x.correct+=Number(hit)
    x.agree+=Number(p===l)
    // Count raw changes, then retain only eligible ones in protected arms.
    function mark(name,z) {
      if(z===p) return
      x[name][2]++
      if(hit) x[name][1]++
      if(z===target) x[name][0]++
    }
    mark('T',t)
    mark('S',s)
    if(p!==l) {
      mark('B',t)
      mark('G',s)
      for(const value of [d1,d2,d3]) mark('R',value)
    }
  }
  return x
}
function combine(bags) {
  const sum=f=>bags.reduce((x,b)=>x+f(b),0)
  const n=sum(x=>x.n), correct=sum(x=>x.correct)
  const stat={PV:0,Pacc:correct*100/n,agree:100*sum(x=>x.agree)/n}
  for(const a of policies) {
    const mul=a==='R'?3:1
    const [w,l,change]=[0,1,2].map(i=>sum(x=>x[a][i]))
    const den=n*mul
    stat[a+'gain']=1000*w/den
    stat[a+'loss']=1000*l/den
    stat[a+'change']=1000*change/den
    stat[a+'acc']=100*(mul*correct+w-l)/den
    stat[a+'V']=10*(100*w-150*l-change)/den-Number('SGR'.includes(a))
  }
  for(const [a,b] of comparisons) {
    const diff=stat[a+'V']-stat[b+'V']
    stat[a+b]=Math.abs(diff)<1e-10?0:diff
  }
  return stat
}
function check(group,expected) {
  for(const k of Object.keys(expected)) near(avg(group.map(v=>v[k])),expected[k])
}
for(let g=0;g<160;g++) {
  const sizes=meta.counts[g]
  assert.equal(sizes.length,20)
  const n=sizes.slice(4).reduce((a,b)=>a+b), start=cursor+sizes.slice(0,4).reduce((a,b)=>a+b)
  const values={new:[],home:[]}
  for(let i=0;i<4;i++) {
    values.home.push(decode(sizes[i],cursor))
    cursor+=sizes[i]
    values.new.push(decode(n,start))
  }
  assert.equal(start,cursor)
  cursor+=n
  assert.deepEqual(values,counts[g])
  for(const t of settings) {
    const group=combine(values[t])
    groups[t].push(group)
    check([group],summary.groups[t][g])
    values[t].forEach((cell,j)=>receivers[t][j].push(combine([cell])))
  }
}
assert.equal(y.length,cursor)
assert.equal(pred.length,c)
assert.equal(c/7,lock.positions)
for(const t of settings) {
  check(groups[t],summary.overall[t])
  receivers[t].forEach((vs,j)=>check(vs,summary.nodes[t][j]))
}
// Independent Bernoulli convolution rather than a combination formula.
let pmf=[1]
for(let i=0;i<160;i++) {
  pmf=Array.from({length:pmf.length+1},(_,k)=>((pmf[k-1]||0)+(pmf[k]||0))/2)
}
const p={}
const keys=['new.GB','new.ST','new.GS','new.GR','new.GP','home.GB']
assert.deepEqual(Object.keys(summary.tests),keys)
for(const key of keys) {
  const [setting,name]=key.split('.'), r=summary.tests[key]
  const xs=groups[setting].map(t=>t[name])
  const k=xs.filter(v=>v>10+1e-9).length
  assert.equal(r.above10,k)
  assert.equal(r.positive,xs.filter(v=>v>1e-9).length)
  p[key]=pmf.slice(k).reduce((a,b)=>a+b)
  near(p[key],r.p)
  near(avg(xs),r.mean)
  const del=xs.map((_,j)=>avg(xs.filter((v,i)=>i!==j)))
  near(Math.min(...del),r.deletion[0])
  near(Math.max(...del),r.deletion[1])
}
const second=keys.slice(1).sort((a,b)=>p[a]-p[b])
for(const key of keys) {
  const r=summary.tests[key]
  let value=p[key]
  if(second.includes(key)) {
    value=Math.min(1,Math.max(...second.slice(0,second.indexOf(key)+1).map((k,i)=>(5-i)*p[k])))
    near(value,r.holm)
  }
  assert.equal(r.pass,value<0.05 && r.mean>10 && r.deletion[0]>0)
}
console.log('Matched every archived decision, 1280 cells, 160 disjoint pool summaries, six direction tests and Holm decisions.')
