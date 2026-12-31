import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {prepareReferral} from '../../../dist/client.js'

const path=f=>new URL(f,import.meta.url)
const text=f=>readFileSync(path(f),'utf8').replaceAll('\r\n','\n')
const sha=x=>createHash('sha256').update(x).digest('hex')
const key=x=>'sha256:'+sha(JSON.stringify(x))
const lock=JSON.parse(text('inputs.json'))
for (const [name,h] of Object.entries(lock.files)) assert.equal(sha(text(name)),h,name)
assert.equal(Object.keys(lock.archives).length,21)
const flag=process.argv[2]
if (flag==='--verify') {
  console.log('Verified selective referral registration')
  process.exit(0)
}
assert.ok(['--write','--check'].includes(flag))
const data=JSON.parse(text('panels.json'))
assert.equal(sha(JSON.stringify(data.map(r=>r.slice(0,5)))),lock.layout)
const scope=key(lock),revision=key(lock.files),origins=lock.models.map(key)
const ids=[0,1,2,3,4]
const sum=xs=>xs.reduce((x,y)=>x+y,0)
const best=xs=>xs.indexOf(Math.max(...xs))
const categories=u=>[u,...[1,2,3].filter(a=>a!==u)]
function advice(u,nn) {
  const votes=[0,0,0]
  for(const j of nn) {
    const [role,,v,,,,gold]=data[j]
    assert.equal(role,0)
    votes[categories(v).indexOf(gold)]++
  }
  return [categories(u)[best(votes)],votes[0]]
}
function review(m,o,x,y) {
  if (x===y&&x!==0) return x
  if (m===3||o===x||o===y) return o
  return x||y||o
}
// All training estimates are in quarter units. Floor within groups, then
// floor across groups. The prior uses only the calibration partition.
function grouped(pairs) {
  const buckets=new Map()
  for(const [g,x] of pairs) {
    if (!buckets.has(g)) buckets.set(g,[])
    buckets.get(g).push(x)
  }
  return [...buckets.values()].map(xs=>Math.floor(sum(xs)/xs.length))
}
function train(receiver) {
  const rank=ids.map(i=>sum(grouped(data.filter(r=>r[0]===0).map(([,g,,,,a,y])=>
    [g,1000000*(Number(a[5+i][0]===y)+Number(a[10+i][0]===y))]))))
  const peers=ids.filter(i=>i!==receiver).sort((i,j)=>rank[j]-rank[i]||i-j).slice(0,2)
  const obs=data.filter(r=>r[0]===1).map(([,g,u,,nn,a,gold])=>{
    const [k,n]=advice(u,nn)
    const o=a[receiver][0],x=a[5+peers[0]][0],y=a[10+peers[1]][0]
    const rewards=[o,k,n>=8?u:o,review(3,o,x,y),review(4,o,x,y)].map((v,j)=>
      (v===gold&&o!==gold?4000:o===gold&&v!==gold?-6000:0)-(j>2?9:0))
    return {g,cell:2*Number(n>=8)+Number(o===u),rewards}
  })
  const global=ids.map(i=>Math.floor(sum(grouped(obs.map(r=>[r.g,r.rewards[i]])))/40))
  const cells=[0,1,2,3].map(c=>ids.map(i=>{
    const xs=grouped(obs.filter(r=>r.cell===c).map(r=>[r.g,r.rewards[i]]))
    return Math.floor((sum(xs)+6*global[i])/(xs.length+6))
  }))
  return {plan:{scope,revision,origins,receiver,peers,cells},fixed:best(global)}
}
const plans=ids.map(train)
const result=[]
for (const [idx,[role,,unknown,,nn,a]] of data.entries()) {
  if (role!==2) continue
  const [k,n]=advice(unknown,nn)
  const state={scope,revision,task:key(idx)}
  for(const {plan,fixed} of plans) {
    const i=plan.receiver,first=a[i][0]
    const action=prepareReferral(plan).decide(scope,{...state,first,unknown,advice:k,unknownVotes:n})
    let calls=0
    const answer=action.finish(()=>state,(source,trial)=>{
      calls++
      return {...state,source,trial,answer:a[trial*5+source][0]}
    })
    assert.equal(calls,action.request?2:0)
    // Score the shadow comparisons only after the selective decision is sealed.
    const x=a[5+plan.peers[0]][0],y=a[10+plan.peers[1]][0]
    const options=[first,k,n>=8?unknown:first,review(3,first,x,y),review(4,first,x,y)]
    const solo=action.request?review(action.method,first,a[5+i][0],a[10+i][0]):action.fallback
    result.push([idx,i,...plan.peers,action.cell,action.local,action.method,fixed,calls,
      ...options,action.fallback,options[action.method],options[fixed],answer,solo])
  }
}
assert.equal(result.length,2710)
const report=JSON.stringify({plans:plans.map(({plan,fixed})=>[plan.peers,plan.cells,fixed]),result})+'\n'
if (flag==='--write') writeFileSync(path('choices.json'),report,{flag:'wx'})
else assert.equal(text('choices.json'),report)
console.log('Verified 2,710 pre-read decisions, realized calls and matched controls')
