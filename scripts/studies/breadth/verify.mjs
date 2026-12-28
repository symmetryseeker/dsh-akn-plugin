// Standard Node only. Verify the paired ledger, task means, F1, all 256 dataset
// sign assignments and breadth gates. This step consumes frozen classifier decisions.
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

const read = file => readFileSync(new URL(file,import.meta.url))
const json = name=>JSON.parse(read(name+'.json'))
const sha = x=>createHash('sha256').update(x).digest('hex')
const lock = json('lock'), summary = json('summary'), flow = json('flow')
const runs = read('paired.csv').toString().trim().split(/\r?\n/).slice(1)
const p = gunzipSync(read('predictions.bin.gz')), y = gunzipSync(read('targets.bin.gz'))
assert.equal(sha(p),lock.sha256)
assert.equal(sha(y),read('targets.sha256').toString().trim())
assert.equal(lock.exchange,json('exchange').readback)
const close = (a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' vs '+b)
const sum = xs=>xs.reduce((a,b)=>a+b,0)
const mean = xs=>sum(xs)/xs.length
const seq = n=>Array.from({length:n},(_,i)=>i)
const tasks = Object.keys(lock.shape)
const contrasts = ['SP','MP','GP','RP','SM','SG']
function exact(v) {
  const x=v.map(a=>Math.round(a*1e8))
  const t=Math.abs(sum(x))
  return seq(256).filter(s=>Math.abs(sum(x.map((v,j)=>(s>>j)&1?v:-v)))>=t).length/256
}
function holm(group) {
  const ordered = Object.values(group).sort((a,b)=>a.p-b.p)
  let high=0,n=ordered.length
  for(const cell of ordered) {
    high=Math.max(high,Math.min(1,cell.p*n--))
    close(high,cell.holm)
    assert.equal(cell.significantPositive,high<.05 && cell.SP_V>0)
  }
  return ordered.filter(c=>c.significantPositive).length
}
let base=0,row=0
for (const [task,[models,pools,arms,n]] of Object.entries(lock.shape)) {
  const c=flow[task].classes
  const sums={}
  assert.equal(n,flow[task].test.kept)
  for(const i of seq(models)) {
    const cell=summary.cells[task][lock.models[i]],stats={}
    const add=(k,v)=>{stats[k]=(stats[k]??0)+v/pools}
    for(const j of seq(pools)) {
      const start=base*models*pools*arms+(i*pools+j)*arms*n
      const at=(h,q)=>p[start+lock.arms.indexOf(h)*n+q]
      const record=[task,lock.models[i],j,n]
      for(const h of lock.arms) {
        const ok=Array(c).fill(0),den=Array(c).fill(0)
        for(let q=0;q<n;q++) {
          const pred=at(h,q),key=y[base+q]
          assert.ok(pred<c && key<c)
          den[pred]++
          den[key]++
          if(pred===key) ok[key]++
          if(h==='C') assert.equal(pred,at('S',q))
        }
        add(h+'_acc',100*sum(ok)/n)
        add(h+'_macroF1',mean(ok.map((v,k)=>200*v/(den[k]||1))))
      }
      for(const name of contrasts) {
        const [a,b]=name
        let g=0,l=0,m=0
        for(let q=0;q<n;q++) {
          const aa=at(a,q),bb=at(b,q),key=y[base+q]
          if(aa===bb) continue
          m++
          if(aa===key) g++
          if(bb===key) l++
        }
        record.push(g,l,m)
        add(name+'_V',(1000*g-1500*l-10*m)/n-Number(b==='P'))
        add(name+'_deltaPP',100*(g-l)/n)
      }
      assert.equal(record.join(','),runs[row++])
    }
    for (const [k,v] of Object.entries(stats)) {
      close(v,cell[k])
      sums[k]=(sums[k]??0)+v/models
    }
  }
  for(const [k,v] of Object.entries(sums)) close(v,summary.tasks[task][k])
  base+=n
}
assert.equal(base,y.length)
assert.equal(row,runs.length)
assert.equal(p.length,base*4*4*6)
const table=Object.values(summary.tasks)
for(const key of Object.keys(summary.overall)) close(mean(table.map(t=>t[key])),summary.overall[key])
const test=summary.primary
close(exact(table.map(t=>t.SP_V)),test.p)
close(exact(table.map(t=>t.MP_V)),summary.matched.p)
const directions = lock.models.map(m=>{
  const series=tasks.map(t=>summary.cells[t][m].SP_V)
  close(exact(series),summary.receivers[m].p)
  close(mean(series),summary.receivers[m].SP_V)
  return series.filter(z=>z>0).length
})
const aggregate=summary.overall.SP_V>=10 && summary.overall.SP_deltaPP>=2 && test.p<.05 &&
  table.every(t=>(sum(table.map(x=>x.SP_V))-t.SP_V)>0)
const broad=aggregate && holm(summary.receivers)===4 && holm(summary.tasks)>=6 &&
  sum(directions)>=24 && Math.min(...directions)>=6
assert.equal(aggregate,test.aggregate)
assert.equal(broad,test.breadth)
console.log('Verified '+p.length+' frozen predictions, '+row+' ledgers, both broad tests and the decision gates.')
