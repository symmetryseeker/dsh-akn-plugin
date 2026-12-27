// Exploratory only. No result here changes the registered split or scoring.
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {hash} from '../science/design.mjs'
import {nodes,load,view,learn,plan} from './design.mjs'
import {inspectCandidate} from '../../../packages/client/src/receiver.ts'

const records=load()
const lines=readFileSync(new URL('panel.csv',import.meta.url),'utf8').trim().split(/\r?\n/).slice(1)
const raw=lines.map(line=>line.split(','))
const round=x=>Number(x.toFixed(7))
function split(seed){
  const rows=structuredClone(records)
  for(const [i,row] of rows.entries()){
    // Hash only the task pseudonym and positions. Every candidate sees the same subset.
    const choose=(kind,n,count)=>{
      const order=Array.from({length:n},(_,k)=>[k,hash(['aen25/check',seed,row.task,kind,k])])
      if(seed!=='regressionOnly')order.sort((a,b)=>a[1]<b[1]?-1:a[1]>b[1]?1:0)
      return new Set(order.slice(0,count).map(x=>x[0]))
    }
    const f=+raw[4*i][3],p=+raw[4*i][4]
    const fix=choose('fix',f,seed==='regressionOnly'?0:Number(f>1))
    const reg=choose('reg',p,Math.min(8,Math.max(0,p-1)))
    row.checks=fix.size+reg.size
    for(const [j,n] of nodes.entries()){
      const line=raw[i*4+j]
      assert.equal(line[5],n)
      const checks=[],hidden=[]
      for(const [test,visible] of [[line[9],fix],[line[10],reg]]){
        for(let k=0;k<test.length;k++)(visible.has(k)?checks:hidden).push(test[k])
      }
      row.signals[n]=inspectCandidate(line[7]==='?'?null:line[7]==='1',
        checks.map(x=>x==='+'?'pass':x==='-'?'fail':'unknown'))
      row.outcomes[n].ok=row.outcomes[n].applied&&hidden.every(x=>x==='+')
    }
  }
  return rows
}
function diagnose(rows){
  const actions=plan(rows.map(view),learn(rows.slice(0,100)))
  const per=[],fixed=new Set(),lost=new Set(),repoNet={},historyNet={}
  let query=0,reads=0,gains=0,losses=0,increment=0,extra=0
  for(const n of nodes){
    let effect=0,advantage=0,chosenNet=0
    for(const [i,r] of rows.entries()){
      const {gate,localFail,repo,random}=actions[i][n]
      const own=r.outcomes[n].ok
      const u=d=>r.outcomes[d.use].ok===own?0:own?-1.5:1
      const net=d=>u(d)-d.query*.01-d.reads*.001
      const v=net(gate)
      if(u(gate)>0){gains++;fixed.add(i)}
      if(u(gate)<0){losses++;lost.add(i)}
      query+=gate.query
      reads+=gate.reads
      effect+=v
      repoNet[r.repo]=(repoNet[r.repo]??0)+v
      increment+=u(gate)-u(localFail)
      if(i<100)continue
      const diff=u(repo)-random.reduce((s,d)=>s+u(d)/3,0)
      chosenNet+=net(repo)
      advantage+=diff
      extra+=diff
      historyNet[r.repo]=(historyNet[r.repo]??0)+diff
    }
    per.push({n,effect:round(effect),advantage:round(advantage),chosenNet:round(chosenNet)})
  }
  const V=gains-1.5*losses-.01*query-.001*reads
  return {per,query,reads,gains,losses,uniqueGained:fixed.size,uniqueLost:lost.size,V:round(V),
    increment,extra:round(extra),pass25:per.every(r=>r.effect>0)&&V-Math.max(...Object.values(repoNet))>1e-8,
    pass26:per.every(r=>r.chosenNet>0&&r.advantage>0)&&extra-Math.max(...Object.values(historyNet))>1e-8}
}
const registered=diagnose(records)
const primary=JSON.parse(readFileSync(new URL('summary.json',import.meta.url),'utf8')).results
assert.equal(registered.V,primary[25].delta)
assert.equal(registered.extra,round(primary[26].delta))
const repeats=Array.from({length:40},(_,i)=>diagnose(split(i)))
const range=k=>{
  const xs=repeats.map(r=>r[k])
  return {min:Math.min(...xs),mean:round(xs.reduce((s,x)=>s+x,0)/40),max:Math.max(...xs),
    positive:xs.filter(x=>x>0).length}
}
const summary={pass25:repeats.filter(r=>r.pass25).length,pass26:repeats.filter(r=>r.pass26).length,
  V:range('V'),extra:range('extra'),increment:range('increment'),losses:range('losses')}
const result={registered,regressionOnly:diagnose(split('regressionOnly')),summary,repeats}
console.log(registered,result.regressionOnly,summary)
const file=new URL('robustness.json',import.meta.url)
const output=JSON.stringify(result,null,2)+'\n'
if(process.argv.includes('--write'))writeFileSync(file,output,{flag:'wx'})
assert.equal(hash(readFileSync(file,'utf8').replaceAll('\r\n','\n')),hash(output))
