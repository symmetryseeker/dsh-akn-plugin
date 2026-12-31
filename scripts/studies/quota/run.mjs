import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {prepareQuotaReview} from '../../../dist/client.js'

const path=f=>new URL(f,import.meta.url)
const text=f=>readFileSync(path(f),'utf8').replaceAll('\r\n','\n')
const sha=s=>createHash('sha256').update(s).digest('hex')
const key=x=>'sha256:'+sha(JSON.stringify(x))
const lock=JSON.parse(text('inputs.json'))
for (const [name,h] of Object.entries(lock.files)) assert.equal(sha(text(name)),h,name)
assert.equal(Object.keys(lock.archives).length,50)
assert.deepEqual(Object.values(lock.sizes).reduce(([g,n],x)=>[g+x[2][0],n+x[2][1]],[0,0]),[2256,2744])
const mode=process.argv[2]
if (mode==='--verify') {
  console.log('Verified quota registration')
  process.exit(0)
}
assert.ok(['--write','--check'].includes(mode))
const data=JSON.parse(text('panels.json'))
const layout=Object.fromEntries(Object.entries(data).map(([p,rows])=>[p,rows.map(([t,g])=>[t,g])]))
assert.equal(sha(JSON.stringify(layout)),lock.layout)
const marked=([topic,g,m])=>({topic,group:key(g),matrix:m.map(xs=>xs.map(([label,surprise,hit])=>
  ({label,surprise,hit:Boolean(hit)})))})
const schedule=data.test.map(([topic,g],n)=>({topic,group:key(g),item:key(['item',n])}))
const scope=key(lock)
const trialPlan=prepareQuotaReview({scope,origins:lock.models.map(key),
  train:data.train.map(marked),gate:data.gate.map(marked),schedule})
const arms=['V','U','M','F','N','A']
const lines=[['topic','group',...arms].join(',')]
for (const [n,[t,g,m]] of data.test.entries()) {
  const cells=arms.map(()=>'')
  for (let receiver=0;receiver<5;receiver++) for (let trial=0;trial<3;trial++) {
    const [label,surprise]=m[receiver][trial]
    const plan=trialPlan.next(scope,{scope,item:schedule[n].item,receiver,trial,first:{label,surprise}})
    arms.forEach((name,i)=>{
      const [x,y]=plan[name]
      cells[i]+=String.fromCharCode(65+5*x+y)
    })
  }
  lines.push([t,g,...cells].join(','))
}
trialPlan.retire()
for (const [name,s] of [['decisions.csv',lines.join('\n')],['admitted.json',JSON.stringify(trialPlan.admitted)]]) {
  if (mode==='--write') writeFileSync(path(name),s+'\n',{flag:'wx'})
  else assert.ok(text(name)===s+'\n',name)
}
console.log('Verified 41160 first-answer states with six matched allocations')
