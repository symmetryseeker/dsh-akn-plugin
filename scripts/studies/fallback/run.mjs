import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {prepareFallbackConfirmation} from '../../../dist/client.js'
import {matchAnswerCoverage} from '../../../packages/evaluation/src/matched-coverage.ts'

const file=name=>new URL(name,import.meta.url)
const [header,...lines]=readFileSync(file('counts.csv'),'utf8').trim().split(/\r?\n/)
assert.equal(header,'cohort,item,proposer,local,private,cross,strong,count')
const id=n=>'sha256:'+String(n).padStart(64,'0')
const groups=new Map(),seen=new Set()

// The candidate is already frozen upstream. Its support counts suffice for
// this policy. Reconstruct an equivalent ballot with no other valid candidate.
function evaluate(i,m,l,x){
  const tag={scope:id(1),revision:id(2),item:id(Number(i)+100)}
  const proposer=id(Number(m[0])),reviewer=id(m==='8B'?7:8)
  const decide=prepareFallbackConfirmation({...tag,proposer,reviewer})
  const samples=Array.from({length:4},(_,j)=>({record:id(10+j),answer:j<l?id(9):null}))
  const output=decide({...tag,origin:proposer,samples},()=>tag,(origin,candidate)=>{
    assert.equal(origin,reviewer)
    assert.equal(candidate,id(9))
    const checks=Array.from({length:4},(_,j)=>({record:id(20+j),agrees:j<x}))
    return {...tag,origin,candidate,checks}
  })
  assert.equal(output.support,l)
  assert.equal(output.reads,l>=2?4:0)
  assert.equal(output.confirmations,l>=2?x:null)
  assert.equal(output.answer,l>=2&&x>=2?id(9):null)
  return output
}

for(const line of lines){
  const [cohort,i,m,ls,ps,xs,hs,ns]=line.split(',')
  assert(['prior','balanced'].includes(cohort)&&['8B','7B'].includes(m))
  const [l,p,x,h,n]=[ls,ps,xs,hs,ns].map(Number)
  assert([l,p,x,h,n].every(Number.isSafeInteger)&&n>0)
  const ballot=k=>k>=0&&k<=4
  assert(ballot(l)&&ballot(x))
  assert(cohort==='prior'?m==='8B'&&p===-1&&ballot(h):ballot(p)&&h===-1)
  const key=[cohort,i,m].join('/')
  if(!groups.has(key)) groups.set(key,[])
  const sig=[key,l,p,x,h].join('/')
  assert(!seen.has(sig))
  seen.add(sig)
  const d=evaluate(i,m,l,x)
  groups.get(key).push({line,l,p,x,h,n,reason:d.reason,accepted:d.answer!==null})
}
const out=[header+',reason,D,S,C,B,R,all,none,privateGate,strongGate']
const binary=flag=>flag?'1/1':'0/1'
for(const [key,rows] of groups){
  const history=key.startsWith('prior/')
  if(!history) assert.equal(rows.reduce((n,r)=>n+r.n,0),625)
  const eligible=rows.filter(r=>r.l>0)
  const quota=eligible.reduce((n,r)=>n+(r.accepted?r.n:0),0)
  function allocate(score){
    const fractions=matchAnswerCoverage({quota,groups:eligible.map(r=>({size:r.n,score:score(r)}))})
    return new Map(eligible.map((r,j)=>[r,fractions[j].take+'/'+fractions[j].total]))
  }
  const s=history?null:allocate(r=>9*Math.min(r.p,r.l)+r.p+r.l)
  const c=allocate(r=>r.l+r.x),b=allocate(r=>r.l),random=allocate(()=>0)
  for(const r of rows){
    const rate=arm=>arm.get(r)??'0/1'
    out.push([r.line,r.reason,binary(r.accepted),history?'-':rate(s),rate(c),rate(b),rate(random),
      binary(r.l>0),'0/1',history?'-':binary(r.l>=2&&r.p>=2),history?binary(r.l>=2&&r.h>=2):'-'].join(','))
  }
}
assert.equal(groups.size,275)
const text=out.join('\n')+'\n'
if(process.argv.includes('--check')) assert.equal(readFileSync(file('policy.csv'),'utf8').replaceAll('\r\n','\n'),text,'stale policy')
else writeFileSync(file('policy.csv'),text)
console.log(groups.size,'question / source blocks and',seen.size,'support strata, no labels used')
