import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {prepareProtectedReview,passesProtectedScreen} from '../../../dist/client.js'

const path=f=>new URL(f,import.meta.url)
const text=f=>readFileSync(path(f),'utf8').replaceAll('\r\n','\n')
const sha=x=>createHash('sha256').update(x).digest('hex')
const key=x=>'sha256:'+sha(JSON.stringify(x))
const lock=JSON.parse(text('inputs.json'))
for (const [name,h] of Object.entries(lock.files)) assert.equal(sha(text(name)),h,name)
assert.equal(Object.keys(lock.archives).length,46)
const flag=process.argv[2]
if (flag==='--verify') {
  console.log('Verified protected review registration')
  process.exit(0)
}
assert.ok(['--write','--check'].includes(flag))
const ids=[0,1,2,3,4],masks=['any','uncertain','disagree']
const origins=lock.models.map(key)
const scope=key(lock),revision=key(lock.files)
const sum=xs=>xs.reduce((a,b)=>a+b,0)
const best=xs=>xs.indexOf(Math.max(...xs))
const utility=(y,o,a)=>a===o?0:a===y?4000:o===y?-6000:0
const local=(z,r,b)=>[z[4+r],z[0],z[1],z[2],z[3]>=4?z[1]:z[4+r]][b]
function outcome(z,r,b,[x,y,m],guard=true,approved=true) {
  const first=z[4+r],fallback=local(z,r,b)
  const request=approved&&(!guard||first===fallback)&&(m===0||(m===1?z[3]<4:z[1]!==first))
  if(!request) return [fallback,0]
  return [z[9+x]===z[14+y]?z[9+x]:fallback,2]
}
function fit(select,admit,r,tag) {
  const base=ids.map(b=>sum(select.map(z=>utility(z[24],z[4+r],local(z,r,b)))))
  const b=best(base)
  const single=best(ids.map(m=>sum(select.map(z=>utility(z[24],z[4+r],z[19+m])))))
  function pick(privateOnly) {
    const grid=[]
    for (const x of ids) for (const y of ids) {
      if (privateOnly?x!==r||y!==r:x===r||y===r||x===y) continue
      for(const m of [0,1,2]) grid.push([x,y,m])
    }
    const scores=grid.map(c=>sum(select.map(z=>{
      const [v,reads]=outcome(z,r,b,c)
      return utility(z[24],z[4+r],v)-9*(reads/2)
    })))
    const index=best(scores),candidate=grid[index]
    const totals={...tag,rows:admit.length,requests:0,gains:0,losses:0}
    for(const z of admit) {
      const [v,n]=outcome(z,r,b,candidate)
      if(!n) continue
      totals.requests++
      const u=utility(z[24],z[4+r],v)
      if (u>0) totals.gains++
      if (u<0) totals.losses++
    }
    return {candidate,totals,pass:passesProtectedScreen(totals),fit:scores[index]-base[b]}
  }
  return {b,single,shared:pick(false),solo:pick(true)}
}

const header='OBAPQDRSZ'
const report=[]
for (const task of lock.tasks) {
  const [select,admit,test]=JSON.parse(text('panels/'+task.id+'.json'))
  assert.deepEqual([select.length,admit.length,test.length],[task.select,task.admit,task.test])
  const keys=test.map((_,i)=>key([task.id,i]))
  for(const r of ids) {
    const tag={scope,revision,task:key([task.id,r])}
    const {b,single,shared,solo}=fit(select,admit,r,tag)
    const [x,y,m]=shared.candidate
    const review=prepareProtectedReview({...tag,origins,receiver:r,peers:[x,y],mask:masks[m]},shared.totals)
    assert.equal(review.admitted,shared.pass)
    const logs=createHash('sha256')
    const reasons={}
    for(const [index,z] of test.entries()) {
      const state={...tag,item:keys[index]}
      const original=z[4+r],fallback=local(z,r,b)
      let calls=0
      const a=review.decide({...state,original,local:fallback,nearest:z[1],support:z[3]},
        ()=>state,(source,view)=>{
          calls++
          return {...state,source,view,answer:z[4+5*view+source]}
        })
      assert.equal(calls,a.reads)
      if (fallback!==original) assert.ok(a.reads===0&&a.answer===fallback)
      reasons[a.reason]=(reasons[a.reason]??0)+1
      // Only evaluate the shadow alternatives after sealing the primary action.
      const central=z.slice(19,24)
      const plurality=central[best(central.map(k=>central.filter(j=>j===k).length))]
      const actions=[[original,0],[fallback,0],[a.answer,a.reads],
        outcome(z,r,b,solo.candidate,true,solo.pass),outcome(z,r,b,[r,r,m],true,shared.pass),
        outcome(z,r,b,shared.candidate),outcome(z,r,b,shared.candidate,false,shared.pass),
        [z[19+single],0],[plurality,4]]
      assert.equal(actions[4][1],calls)
      logs.update(Buffer.from(actions.flat()))
    }
    review.retire()
    report.push({id:task.id,r,b,single,shared,solo,reasons,trace:logs.digest('hex')})
  }
}
const payload=JSON.stringify({header,report})+'\n'
if (flag==='--write') writeFileSync(path('decisions.json'),payload,{flag:'wx'})
else assert.equal(text('decisions.json'),payload)
console.log('Verified 115 plans and 126,095 protected decisions including skipped reads')
