// Independent standard-Node replay of the entire policy selection and score calculation.
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import assert from 'node:assert/strict'

const read=file=>readFileSync(new URL(file,import.meta.url))
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const load=file=>JSON.parse(read(file+'.json'))
const lock=load('lock'), refs=load('inputs'), reviews=load('reviews')
const r=load('results'), cells=load('cells')
const pred=gunzipSync(read('predict.gz')), y=gunzipSync(read('target.gz'))
assert.equal(sha(pred),lock.sha256)
assert.equal(sha(y),read('target.sha256').toString().trim())
const peers=[0,1,2]
const pop=m=>peers.reduce((n,j)=>n+((m>>j)&1),0)
const masks=Array.from({length:8},(_,i)=>i)
const names=['clean','shifted','forecast']
const fresh=()=>({clean:{},shifted:{},forecast:{}})
const add=(s,values,d)=>{for(const k in values) s[k]=(s[k]??0)+values[k]/d}
const near=(x,z)=>assert.ok(Math.abs(x-z)<1e-7,x+' vs '+z)
function check(out,expected) {
  assert.deepEqual(Object.keys(out).sort(),Object.keys(expected).sort())
  for(const k in out) near(out[k],expected[k])
}
function combine(out,part,d) {
  for(const key in part) add(out[key],part[key],d)
}
function compare(got,expected) {
  for(const key of names) check(got[key],expected[key])
}
function policies(info,kind,source) {
  const scores=peers.map(j=>{
    const correct=info.reviews[j][j===source?kind:0]
    return correct.reduce((s,v,k)=>{
      const n=info.count[k]
      assert.ok(v<=n && v>=0 && n>=2 && n<=8)
      return s+v*(840/n)
    },0)
  })
  // Equivalent integer comparison to a rational sum of class recalls.
  const selected=peers.filter(j=>scores[j]>840)
  const g=selected.reduce((bits,j)=>bits|(1<<j),0)
  const worst=peers.filter(j=>scores[j]===Math.min(...scores)).at(-1)
  const rand=masks.filter(m=>pop(m)===selected.length)
  assert.ok(rand.includes(g))
  return {A:[7],P:[0],T:[7^(1<<worst)],G:[g],M:rand}
}

const overall=fresh(), byModel=Object.fromEntries(lock.models.map(m=>[m,fresh()]))
let base=0,offset=0
for(const [dataset,item] of Object.entries(refs)) {
  const n=item.uniqueTest
  const task=fresh()
  for(const [i,model] of lock.models.entries()) {
    const byEnv=fresh()
    for(let round=0;round<4;round++) {
      const history=reviews[dataset][4*i+round]
      const h=history.count.reduce((a,b)=>a+b)
      // Class codes sort as strings. JS object iteration puts integer keys before "-1".
      assert.deepEqual(history.count,Object.keys(item.counts).sort().map(k=>Math.min(8,Math.floor(item.counts[k]/4))))
      const clean=offset
      for(let block=0;block<7;block++) {
        const kind=Math.ceil(block/3),source=(block-1)%3
        const chosen=policies(history,kind,source)
        const gate=chosen.G[0]
        const values={kept:pop(gate),records:h*pop(gate)}
        if(kind===0) values.cleanPass=pop(gate)/3
        else {
          values.specialPass=(gate>>source)&1
          values.cleanPass=(pop(gate)-values.specialPass)/2
          values.specialError=kind===1?1:history.errors[source]/h
        }
        const correct=[]
        for(const m of masks) {
          let count=0
          const start=offset+m*n
          for(let q=0;q<n;q++) {
            const a=pred[start+q]
            assert.ok(a<history.count.length && y[base+q]<history.count.length)
            count+=a===y[base+q]
            if(kind && !(m&(1<<source))) assert.equal(a,pred[clean+m*n+q])
          }
          correct.push(count)
        }
        for(const [key,ms] of Object.entries(chosen)) {
          values[key+'_acc']=100*ms.reduce((s,m)=>s+correct[m],0)/(ms.length*n)
        }
        for(const pair of ['GM','GP','GA','GT','AP','MP','TP']) {
          const [a,b]=pair
          let diff=0,swing=0,change=0
          for(const l of chosen[a]) for(const r of chosen[b]) {
            diff+=correct[l]-correct[r]
            for(let q=0;q<n;q++) {
              const u=pred[offset+l*n+q],v=pred[offset+r*n+q],t=y[base+q]
              change+=u!==v
              swing+=(u===t)!==(v===t)
            }
          }
          const scale=1000/(n*chosen[a].length*chosen[b].length)
          values[pair+'_gain']=(swing+diff)*scale/2
          values[pair+'_loss']=(swing-diff)*scale/2
          values[pair+'_change']=change*scale
          values[pair+'_deltaPP']=diff*scale/10
          values[pair+'_V']=(1.25*diff-.25*swing-.01*change)*scale-Number(b==='P')
        }
        add(byEnv[names[kind]],values,kind===0?4:12)
        offset+=n*8
      }
    }
    compare(byEnv,cells[dataset][model])
    combine(task,byEnv,4)
    combine(byModel[model],byEnv,16)
  }
  compare(task,r.tasks[dataset])
  combine(overall,task,16)
  base+=n
}
assert.equal(base,y.length)
assert.equal(offset,pred.length)
compare(overall,r.overall)
for(const k of lock.models) compare(byModel[k],r.receivers[k])
const secondary=['shifted.GP','shifted.GA','shifted.GT','forecast.GM','clean.GP','clean.GA']
const primary='shifted.GM'
assert.deepEqual(Object.keys(r.tests),[primary,...secondary])
const freq=Array(17).fill(0)
for(let mask=0;mask<65536;mask++) freq[mask.toString(2).split('1').length-1]++
for(const [id,test] of Object.entries(r.tests)) {
  const [env,ab]=id.split('.')
  const vs=Object.values(r.tasks).map(row=>row[env][ab+'_V'])
  const count=vs.filter(x=>x>10+1e-8).length
  const total=vs.reduce((a,b)=>a+b)
  const p=freq.slice(count).reduce((a,b)=>a+b)/65536
  assert.equal(count,test.over10)
  near(p,test.p)
  near(total/16,test.V)
  near((total-Math.max(...vs))/15,test.omit[0])
  near((total-Math.min(...vs))/15,test.omit[1])
  if(id===primary) assert.equal(test.passes,p<.05 && total/16>10 && total>Math.max(...vs))
}
let high=0
secondary.sort((a,b)=>r.tests[a].p-r.tests[b].p).forEach((id,j)=>{
  high=Math.min(1,Math.max(high,(6-j)*r.tests[id].p))
  near(high,r.tests[id].holm)
})
console.log('Verified '+offset+' prediction entries, all 64 receiver cells and seven direction tests.')
