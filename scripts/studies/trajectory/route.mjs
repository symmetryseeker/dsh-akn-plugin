// Enumerate the finite design. Never read test reward_info or conversation text.
import { readFileSync,writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { rankTrajectoryWindow as rank } from '../../../dist/client.js'

const root=process.argv[2]
const file=f=>join(root,f+'.json')
const digest=path=>createHash('sha256').update(readFileSync(path)).digest('hex')
const {history,tasks}=JSON.parse(readFileSync(file('inputs')))
const models=[0,1,2]
const indices=m=>[0,1,2,3].map(i=>4*m+i)
const totals=[0,0,0], peers=[0,0,0], novel=[0,0,0]
const decisions=tasks.map(({domain,rows},task)=>{
  assert.equal(rows.length,12)
  totals[domain]++
  const prior=history[domain]
  const roster=rows.map((r,i)=>({...r,domain,task,source:Math.floor(i/4),trial:i%4}))
  const delegate=models.reduce((best,m)=>prior[m].wins>prior[best].wins ? m : best)
  const single=models.map(receiver=>{
    const ids=indices(receiver)
    const y=rank({domain,task,receiver,history:[prior[receiver]],rows:ids.map(i=>roster[i])})
    return ids[y.selected]
  })
  const panels=models.map(receiver=>{
    const local=indices(receiver)
    const [left,right]=models.filter(m=>m!==receiver).map(indices)
    const choices=[]
    for(const i of local) for(const j of local) if(i<j) for(const a of left) for(const b of right){
      const ids=[i,j,a,b]
      const y=rank({domain,task,receiver,history:prior,rows:ids.map(k=>roster[k])})
      peers[receiver]+=Number(y.peer)
      novel[receiver]+=Number(y.novel)
      choices.push([ids[y.selected],ids[y.restricted],ids[y.fixed],Number(y.novel)])
    }
    assert.equal(choices.length,96)
    return choices
  })
  return [domain,delegate,single,panels]
})
assert.deepEqual(totals,[38,86,86])
writeFileSync(file('choices'),JSON.stringify(decisions)+'\n')
const lock={totals,history,peers,novel,
  inputs:digest(file('inputs')),usage:digest(file('usage')),choices:digest(file('choices'))}
const path=new URL('lock.json',import.meta.url)
if(process.argv[3]==='--freeze') writeFileSync(path,JSON.stringify(lock,null,2)+'\n',{flag:'wx'})
else assert.deepEqual(lock,JSON.parse(readFileSync(path)))
console.log({totals,peers,novel,choices:lock.choices})
