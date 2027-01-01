import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { allocateChallenges } from '../../../dist/client.js'

const root=process.argv[2]
const hash=x=>createHash('sha256').update(x).digest('hex')
const load=f=>JSON.parse(readFileSync(join(root,f+'.json'),'utf8'))
const save=(f,x)=>{
  const b=JSON.stringify(x)+'\n'
  writeFileSync(join(root,f+'.json'),b)
  return hash(b)
}
const pick=v=>v.indexOf(Math.max(...v))
const gap=v=>{
  const [first,second]=[...v].sort((a,b)=>b-a)
  return first-second
}
const uncertain=v=>v.map((x,i)=>[gap(x),i]).sort(([a,i],[b,j])=>a-b||i-j).slice(0,5).map(x=>x[1])
const reports=load('reports')
const order=Array.from({length:10000},(_,i)=>i).sort((a,b)=>{
  const x=hash('aen92/position/'+a),y=hash('aen92/position/'+b)
  return x<y?-1:x>y?1:a-b
})
const plans=[]
const freeze=[]
for(let m=0;m<4;m++) {
  const sources=[m,...[0,1,2,3].filter(i=>i!==m)]
  for(let b=0;b<100;b++) {
    const items=order.slice(100*b,100*b+100)
    const rows=items.map(item=>({item,local:reports[m][item],peers:sources.slice(1).map(j=>reports[j][item])}))
    const pooled=rows.map(r=>r.local.map((x,i)=>x+r.peers.reduce((s,v)=>s+v[i],0)))
    const d=allocateChallenges({sources,rows,budget:5,rank:'peer'})
    const q=allocateChallenges({sources,rows,budget:5,rank:'private'})
    const l=uncertain(rows.map(row=>row.local)).map(i=>items[i])
    const a=uncertain(pooled).map(i=>items[i])
    const sets=[d.requests,q.requests,l,a]
    freeze.push([m,b,items,sets])
    plans.push({m,b,items,d,q,pooled,sets})
  }
}
const requests=save('requests',freeze)
// No panel has been opened until all four model schedules have been fixed.
const panels=load('panels')
const read=item=>({item,counts:panels[item]})
const open=(item,answer)=>{
  const v=panels[item], n=v.reduce((a,b)=>a+b,0)
  const winner=v.findIndex(k=>2*k>n)
  return winner<0?answer:winner
}
const outputs=plans.map(({m,b,items,d,q,pooled,sets})=>{
  const dv=d.resolve(read), qv=q.resolve(read)
  const answers=items.map((item,i)=>{
    const {current:c,proposed:p,eligible}=d.decisions[i]
    const [D,Q,L,A]=sets.map(ids=>ids.includes(item))
    const f=pick(pooled[i])
    // C, G, L, Q, F, U, A, D with null for unresolved.
    return [item,Number(eligible),p,c,D?p:c,L?open(item,c):c,qv[i],f,D?open(item,c):c,A?open(item,f):f,dv[i]]
  })
  return [m,b,answers]
})
const decisions=save('decisions',outputs)
const lock={requests,decisions,receivers:4,batches:100,items:order.length}
const path=new URL('lock.json',import.meta.url)
if(process.argv.includes('--check')) assert.deepEqual(JSON.parse(readFileSync(path,'utf8')),lock)
else writeFileSync(path,JSON.stringify(lock,null,2)+'\n')
console.log(lock)
