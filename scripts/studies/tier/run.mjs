import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {prepareTierReview} from '../../../dist/client.js'

const path=f=>new URL(f,import.meta.url)
const text=f=>readFileSync(path(f),'utf8').replaceAll('\r\n','\n')
const sha=s=>createHash('sha256').update(s).digest('hex')
const key=x=>'sha256:'+sha(JSON.stringify(x))
const lock=JSON.parse(text('inputs.json'))
for (const [name,h] of Object.entries(lock.files)) assert.equal(sha(text(name)),h,name)
assert.equal(Object.keys(lock.archives).length,90)
assert.deepEqual(lock.sizes,{train:1120,gate:1121,test:6470})
const mode=process.argv[2]
if (mode==='--verify') {
  console.log('Verified tier registration')
  process.exit(0)
}
assert.ok(['--write','--check'].includes(mode))
const data=JSON.parse(text('panels.json'))
const layout=Object.fromEntries(Object.entries(data).map(([p,rows])=>[p,rows.map(([t,g])=>[t,g])]))
assert.equal(sha(JSON.stringify(layout)),lock.layout)
const marked=([,g,,m])=>({topic:0,group:key(g),matrix:m.map(xs=>xs.map(([label,surprise,hit])=>
  ({label,surprise,hit:Boolean(hit)})))})
const schedule=data.test.map(([,g],n)=>({topic:0,group:key(g),item:key(['item',n])}))
const scope=key(lock)
const plan=prepareTierReview({scope,origins:lock.models.map(key),train:data.train.map(marked),
  gate:data.gate.map(marked),schedule},data.gate.map(r=>Boolean(r[2])))
const arms=['V','U','M','F','N','A','B','T']
const lines=[['group','caps',...arms].join(',')]
for (const [n,[,g,,m]] of data.test.entries()) {
  const cells=arms.map(()=>'')
  let caps=''
  for (let receiver=0;receiver<5;receiver++) for (let trial=0;trial<3;trial++) {
    const [label,surprise]=m[receiver][trial]
    const d=plan.next(scope,{scope,item:schedule[n].item,receiver,trial,first:{label,surprise}})
    caps+=d.cap
    arms.forEach((name,i)=>{
      const [x,y]=d[name]
      assert.ok(name!=='T'||Number(x!==receiver)+Number(y!==receiver)<=d.cap)
      cells[i]+=String.fromCharCode(65+5*x+y)
    })
  }
  lines.push([g,caps,...cells].join(','))
}
plan.retire()
const info={caps:plan.caps,support:plan.support,legacy:plan.admitted[0]}
for (const [name,s] of [['decisions.csv',lines.join('\n')],['policy.json',JSON.stringify(info)]]) {
  if (mode==='--write') writeFileSync(path(name),s+'\n',{flag:'wx'})
  else assert.ok(text(name)===s+'\n',name)
}
console.log('Verified 97050 first-answer states with eight allocations')
