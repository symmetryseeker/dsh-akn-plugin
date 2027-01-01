// Independent score audit, including ties, coverage and the primary tail areas.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
const read=f=>readFileSync(new URL(f,import.meta.url),'utf8').replaceAll('\r\n','\n')
for(const [name,code] of Object.entries(JSON.parse(read('digests.json')))){
  assert.equal(createHash('sha256').update(read(name)).digest('hex'),code)
}
const report=JSON.parse(read('summary.json'))
const close=(a,b,tol=1e-7)=>assert(Math.abs(a-b)<tol,'numeric disagreement '+a+' vs '+b)
const rows=f=>read(f).trimEnd().split('\n').slice(1).map(line=>line.split(','))
const rational=a=>a.split('/').map(Number).reduce((a,b)=>a/b)
const blocks=new Map()
for(const [cohort,i,m,l,p,x,h,g,n] of rows('grades.csv')){
  const key=[cohort,i,m].join('/')
  if(!blocks.has(key)) blocks.set(key,[])
  const r={l:+l,p:+p,x:+x,h:+h,g:+g,n:+n}
  assert.equal(r.g===-1,r.l===0)
  blocks.get(key).push(r)
}
const labels=read('by-block.csv').trimEnd().split('\n')[0].split(',')
const table=new Map(rows('by-block.csv').map(r=>[r.slice(0,3).join('/'),Object.fromEntries(
  labels.slice(3).map((k,i)=>[k,r[i+3]?rational(r[i+3]):0]))]))
assert.equal(table.size,275)
assert.equal(blocks.size,275)
const all={prior:report.prior,balanced:report.balanced,...report.byProposer}
const totals=Object.fromEntries(Object.keys(all).map(k=>[k,{}]))
const questions=new Map()
for(const [block,b] of blocks){
  const [cohort,i,m]=block.split('/')
  const counts=table.get(block)
  const quota=b.reduce((v,r)=>v+(r.l>=2&&r.x>=2?r.n:0),0)
  const rank={S:r=>Math.min(r.l,r.p)+(r.l+r.p)/10,C:r=>r.l+r.x,B:r=>r.l,R:()=>0}
  const accept={D:r=>r.l>=2&&r.x>=2,privateGate:r=>r.l>=2&&r.p>=2,
    strongGate:r=>r.l>=2&&r.h>=2,all:r=>r.l>0,none:()=>false}
  const outcomes={}
  for(const arm of Object.keys(all[cohort].arms)){
    let ok=0,wrong=0
    if(arm in rank){
      const bins=new Map()
      for(const r of b) if(r.l){
        const score=rank[arm](r)
        if(!bins.has(score)) bins.set(score,[0,0])
        bins.get(score)[r.g]+=r.n
      }
      let left=quota
      for(const [, [bad,good]] of [...bins].sort(([a],[b])=>b-a)){
        const k=Math.min(left,bad+good)
        ok+=k*good/(bad+good)
        wrong+=k*bad/(bad+good)
        left-=k
      }
      assert.equal(left,0)
    }else for(const r of b) if(accept[arm](r)){
      if(r.g===1) ok+=r.n
      else wrong+=r.n
    }
    close(ok,counts[arm+'OK'])
    close(wrong,counts[arm+'Wrong'])
    outcomes[arm]=ok-2*wrong
    close(outcomes[arm],counts[arm+'U'])
    for(const side of cohort==='prior'?[cohort]:[cohort,m]){
      const t=totals[side][arm]??={ok:0,bad:0}
      t.ok+=ok
      t.bad+=wrong
    }
  }
  if(cohort==='balanced'){
    const changes=questions.get(i)??{S:0,none:0}
    for(const name of ['S','none']) changes[name]+=(outcomes.D-outcomes[name])/1250
    questions.set(i,changes)
  }
}
for(const [k,group] of Object.entries(all)) for(const [name,r] of Object.entries(group.arms)){
  const t=totals[k][name]
  close(t.ok,r.correct)
  close(t.bad,r.wrong)
  close(group.n-t.ok-t.bad,r.unresolved)
  close((t.ok+t.bad)/group.n,r.coverage)
  if(t.ok+t.bad) close(t.bad/(t.ok+t.bad),r.risk)
  else assert.equal(r.risk,null)
  close((t.ok-2*t.bad)*1000/group.n,r.utilityPer1000)
}
assert.equal(questions.size,128)
function integrate(lo){
  const dx=(Math.PI/2-lo)/30000
  let sum=0
  for(let j=0;j<30000;j++) sum+=Math.cos(lo+(j+.5)*dx)**126
  return sum*dx
}
const norm=2*integrate(0)
const p=t=>integrate(Math.atan(t/Math.sqrt(127)))/norm
for(const [name,limit] of [['S',.005],['none',.01]]){
  const diff=[...questions.values()].map(q=>q[name])
  const mean=diff.reduce((a,b)=>a+b,0)/128
  const se=Math.sqrt(diff.reduce((a,x)=>a+(x-mean)**2,0)/(127*128))
  const r=report.DminusPerOpportunity[name]
  close(r.delta,mean)
  close(r.standardError,se)
  close(p((r.ci95[1]-mean)/se),.025)
  close(p((mean-r.ci95[0])/se),.025)
  close(r.p,p((mean-limit)/se))
  assert.equal(r.passed,r.p<.025)
}
assert.equal(report.jointPass,report.DminusPerOpportunity.S.passed&&report.DminusPerOpportunity.none.passed)
console.log('Verified all matched allocations, delivered answers, abstentions and paired tests')
