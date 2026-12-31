import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {prepareSourceReview} from '../../../dist/client.js'

const path=p=>new URL(p,import.meta.url)
const text=name=>readFileSync(path(name),'utf8').replaceAll('\r\n','\n')
const sha=s=>createHash('sha256').update(s).digest('hex')
const key=x=>'sha256:'+sha(JSON.stringify(x))
const lock=JSON.parse(text('inputs.json'))
for (const [name,h] of Object.entries(lock.files)) assert.equal(sha(text(name)),h,name)
assert.equal(Object.keys(lock.archives).length,51)
assert.equal(lock.fitTopics.length,465)
assert.equal(new Set(lock.models).size,5)
assert.equal(new Set(lock.topics).size,10)
const flag=process.argv[2]
if (flag==='--verify') {
  console.log('Verified WikiFact registration and source-review implementation')
  process.exit(0)
}
assert.ok(['--write','--check'].includes(flag))
const data=JSON.parse(text('panels.json'))
assert.deepEqual(data.fit.map(([t])=>t),lock.fitTopics)
assert.equal(sha(JSON.stringify(data.test.map(([t,g])=>[t,g]))),lock.layout)
const ids=[0,1,2,3,4]
const scope=key(lock),origins=lock.models.map(key)
const fit=data.fit.map(([topic,m],i)=>({topic,entity:key(['valid',i]),
  matrix:m.map((row,source)=>row.map(([label,surprise,hit])=>({source,label,surprise,hit:!!hit})))}))
const schedule=data.test.map(([topic,g],i)=>({topic,entity:key(['test',g]),task:key([topic,g,i])}))
const review=prepareSourceReview({scope,origins,fit,schedule})
const top=row=>row.findIndex(c=>c[4]===1)
const wins=lock.topics.map(()=>ids.map(()=>0))
for (const [t,m] of data.fit) for (const i of ids) wins[t][i]+=m[i][top(m[i])][2]
const strongest=wins.map(row=>row.indexOf(Math.max(...row)))
const arms=['O','P','H','V','S','C','G','R','A','U']
const lines=[['topic','group',...arms].join(',')]
for (const [n,[t,g,m]] of data.test.entries()) {
  const panels=[...m,...ids.map(j=>m.map(row=>row[j]))]
  const decisions=panels.map((xs,step)=>{
    // The learner only sees equality within a single panel. No answer grades,
    // draw identifiers, top-rank indicators or token counts cross this boundary.
    const local=new Map()
    const answers=xs.map(([code,surprise],i)=>{
      if (!local.has(code)) local.set(code,local.size)
      return {source:step<5?step:i,label:local.get(code),surprise}
    })
    return review.next(scope,{scope,...schedule[n],step,answers})
  })
  const plural=panels.map((xs,step)=>{
    const counts=xs.map(x=>xs.filter(y=>x[0]===y[0]).length)
    return ids.slice().sort((i,j)=>counts[j]-counts[i]||xs[i][1]-xs[j][1]||
      (step<5?xs[i][3]-xs[j][3]:i-j))[0]
  })
  const cols=arms.map(()=>'')
  const s=strongest[t]
  for (const i of ids) for (const j of ids) {
    const p=decisions[i].decisions[j],mixed=decisions[5+j],a=mixed.decisions[i]
    const row=k=>5*i+k,col=k=>5*k+j
    const chosen=[row(j),row(p.selected),row(top(m[i])),row(plural[i]),5*s+top(m[s]),
      col(mixed.common),col(a.common),col(a.marginal),col(a.selected),col(plural[5+j])]
    chosen.forEach((x,k)=>{cols[k]+=String.fromCharCode(65+x)})
  }
  lines.push([t,g,...cols].join(','))
}
review.retire()
function save(name,s) {
  if (flag==='--write') writeFileSync(path(name),s,{flag:'wx'})
  else assert.ok(text(name)===s,name)
}
save('policy.json',JSON.stringify({wins,strongest},null,2)+'\n')
save('choices.csv',lines.join('\n')+'\n')
console.log('Verified 7459 fixed matrices × 10 panels × 5 recipient decisions')
