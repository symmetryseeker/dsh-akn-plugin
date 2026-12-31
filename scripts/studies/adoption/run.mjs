import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {prepareAnswerAdoption,prepareTokenReview} from '../../../dist/client.js'

const path=p=>new URL(p,import.meta.url)
const text=name=>readFileSync(path(name),'utf8').replaceAll('\r\n','\n')
const sha=s=>createHash('sha256').update(s).digest('hex')
const key=x=>'sha256:'+sha(JSON.stringify(x))
const lock=JSON.parse(text('inputs.json'))
for(const [name,h] of Object.entries(lock.files)) assert.equal(sha(text(name)),h,name)
assert.deepEqual(Object.values(lock.sizes).map(xs=>[xs.length,xs.reduce((s,x)=>s+x,0)]),
  [[144,192],[180,256],[397,552]])
assert.equal(Object.keys(lock.archives).length,11)
if (process.argv[2]==='--verify') {
  console.log('Verified QuAC partition and adoption code')
  process.exit(0)
}
const data=JSON.parse(text('panels.json'))
for (const part of ['rank','cal','raw','dialect'])
  assert.deepEqual(data[part].map(g=>g.length),lock.sizes[part]??lock.sizes.test)

const origins=lock.models.map(key)
const ranking=data.rank.map((grades,g)=>({article:key(['rank',g]),grades}))
const calibration=data.cal.map((rows,g)=>({article:key(['cal',g]),
  items:rows.map(([answers,scores])=>({answers,scores}))}))
const schedule=[],cases=[]
for (const view of ['raw','dialect']) for (const [g,group] of data[view].entries())
  for (const [j,[answers]] of group.entries()) {
    schedule.push({article:key(['test',g]),task:key([view,g,j])})
    cases.push({view,g,j,answers})
  }
const scope=key([lock,origins,ranking,calibration,schedule])
const policy=prepareAnswerAdoption({scope,origins,ranking,calibration,schedule})
const {order,weights,examples,lean,complete}=policy.summary
const quant=xs=>xs.map(x=>Math.round(x*1000))
const summary={order,weights,examples,lean:quant(lean),complete:quant(complete)}
const ledger=['view,group,item,S,Z,C,J,M,F,L,A,votes,benefit']
for (const [t,{view,g,j,answers}] of cases.entries()) {
  const {article,task}=schedule[t]
  const out=policy.decide(scope,{scope,origins,article,task,answers})
  const baseline=prepareTokenReview({scope,task,origins,order,weights,mode:'all'})
  let step=baseline.advance(scope,null)
  while(step.request) {
    const {request}=step
    const tokens=[...new Set(answers[request.index].words)]
    step=baseline.advance(scope,{...request,tokens})
  }
  assert.equal(step.reads,5)
  assert.ok(out.selected===out.anchor || out.selected===out.proposal)
  ledger.push([view,g,j,out.anchor,out.anchor,out.proposal,out.equal,step.selected,
    out.fixed,out.lean,out.selected,out.votes,out.benefit].join(','))
}
policy.retire()
assert.equal(ledger.length,1105)
for (const [name,s] of [['policy.json',JSON.stringify(summary,null,2)+'\n'],
                        ['choices.csv',ledger.join('\n')+'\n']]) {
  if (process.argv[2]==='--write') writeFileSync(path(name),s,{flag:'wx'})
  else {
    assert.equal(process.argv[2],'--check')
    assert.equal(text(name),s)
  }
}
console.log('Verified 1,104 frozen decisions without evaluation scores.')
