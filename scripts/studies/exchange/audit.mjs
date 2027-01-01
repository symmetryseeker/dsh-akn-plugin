// Independent replay from frozen anonymized votes. No source archives or model calls.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'

const read=f=>readFileSync(new URL(f,import.meta.url),'utf8').replaceAll('\r\n','\n')
const summary=JSON.parse(read('summary.json'))
const rows=read('by-question.csv').trim().split('\n').map(line=>line.split(','))
const keys=rows.shift()
const questions=new Map(rows.map(row=>[row[0],Object.fromEntries(keys.map((k,i)=>[k,+row[i]]))]))
const near=(x,y)=>assert(Math.abs(x-y)<1e-8,'numerical disagreement')
const counts=new Map()
const totals=Object.fromEntries([...'PADFCH'].map(a=>[a,[0,0]]))
const flows={P:[[0,0],[0,0]],D:[[0,0],[0,0]]}
const actions = new Map(read('choices.csv').trim().split('\n').slice(1).map(line=>{
  const [key,req,P,A,D,F,C,H]=line.split(',')
  return [key,{req,P,A,D,F,C,H}]
}))
let requests=0
for(const line of read('truth.csv').trim().split('\n').slice(1)){
  const [i,x,g,num]=line.split(',')
  const n=Number(num), v=actions.get(x)
  const row=counts.get(i)||{size:0,requests:0}
  row.size+=n
  requests+=n*Number(v.req)
  row.requests+=n*Number(v.req)
  for(let m=0;m<2;m++){
    for(const a of 'PADFCH'){
      const hit=v[a][m]===g
      row[a+m]=(row[a+m]??0)+n*hit
      totals[a][m]+=n*hit
      if(a==='P'||a==='D'){
        if(hit && v.A[m]!==g) flows[a][m][1]+=n
        if(!hit && v.A[m]===g) flows[a][m][0]+=n
      }
    }
  }
  counts.set(i,row)
}
assert.equal(questions.size,125)
assert.equal(counts.size,125)
assert.equal(requests,summary.exchanges.D)
for(const [id,row] of counts){
  assert.equal(row.size,2500)
  for(const [k,v] of Object.entries(row)) if(k!=='size') assert.equal(questions.get(id)[k],v)
}
for(const arm of 'PADFCH') assert.deepEqual(totals[arm],summary.arms[arm].correct)
for(const [a,margin] of [['P',.01],['D',.005]]){
  const r=summary.arms[a].exchangeMinusThis
  assert.deepEqual(flows[a],r.transitions.map(x=>[x.gain,x.loss]))
  const diff=[...counts.values()].map(q=>(q.A0+q.A1-q[a+'0']-q[a+'1'])/5000)
  const mu=diff.reduce((x,y)=>x+y,0)/125
  const se=Math.sqrt(diff.reduce((s,x)=>s+(x-mu)**2,0)/(124*125))
  near(r.delta,mu)
  near(r.standardError,se)
  const critical=1.979280116593 // 97.5th percentile, Student t with 124 df
  near(r.ci95[0],mu-critical*se)
  near(r.ci95[1],mu+critical*se)
  // Integrate the Student tail numerically rather than using score.py's recurrence.
  const integrand=x=>Math.cos(x)**123
  const integrate=lo=>{
    const dx=(Math.PI/2-lo)/20000
    let s=0
    for(let k=0;k<20000;k++) s+=integrand(lo+(k+.5)*dx)
    return dx*s
  }
  const p=integrate(Math.atan((mu-margin)/se/Math.sqrt(124)))/(2*integrate(0))
  near(p,r.p)
  assert.equal(r.passed,p<.025)
  const net=flows[a].reduce((s,[good,bad])=>s+good-2*bad,0)
  near(net*1000/625000,r.utilityPer1000)
  console.log(a,'net',net,'additional reports',4*(summary.exchanges.A-summary.exchanges[a]))
}
for(const [file,hash] of Object.entries(JSON.parse(read('digests.json')))){
  assert.equal(createHash('sha256').update(read(file)).digest('hex'),hash)
}
console.log('Independent question totals, changes, t intervals and tail probabilities agree')
