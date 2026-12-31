import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {prepareTokenReview} from '../../../dist/client.js'

const path=p=>new URL(p,import.meta.url)
const text=p=>readFileSync(path(p),'utf8').replaceAll('\r\n','\n')
const sha=s=>createHash('sha256').update(s).digest('hex')
const id=x=>'sha256:'+sha(JSON.stringify(x))
const lock=JSON.parse(text('inputs.json'))
const sum=xs=>xs.reduce((a,b)=>a+b,0)
for(const [file,digest] of Object.entries(lock.files)) assert.equal(sha(text(file)),digest,file)
assert.deepEqual(Object.values(lock.sizes).map(xs=>[xs.length,sum(xs)]),[[115,115],[354,355]])
if (process.argv[2]==='--verify') {
  console.log('Verified NarrativeQA roster and frozen decisions')
  process.exit(0)
}
const data=JSON.parse(text('panels.json'))
for (const [part,groups] of Object.entries(data))
  assert.deepEqual(groups.map(g=>g.length),lock.sizes[part])
const slots=[0,1,2,3,4]
const fit=data.valid.flat()
const totals=slots.map(i=>sum(fit.map(row=>row[1][i])))
const order=slots.slice().sort((i,j)=>totals[j]-totals[i]||i-j)
const weights=totals.map(v=>1+Math.round(v/(1000*fit.length)))
const origins=lock.models.map(id)
const policy={order,weights,totals}
const scope=id([lock,policy])
const csv=['group,item,arm,selected,sequence']
function dice(tokens) {
  const values=order.map(i=>sum(order.map(j=>{
    const a=tokens[i],b=new Set(tokens[j])
    const denom=a.length+b.size
    return denom?Math.round(2e6*a.filter(t=>b.has(t)).length/denom):1e6
  })))
  return order[values.indexOf(Math.max(...values))]
}

for (const [g,group] of data.test.entries()) for (const [j,[tokens]] of group.entries()) {
  const task=id([scope,g,j])
  const log=(arm,i,sequence)=>csv.push([g,j,arm,i,sequence.join('')].join(','))
  log('S',order[0],order.slice(0,1))
  log('J',dice(tokens),order)
  let expected
  for(const [arm,mode] of Object.entries({U:'all',F:'all',Q:'identical',A:'coordinate'})) {
    const p=prepareTokenReview({scope,task,origins,order,mode,weights:arm==='U'?slots.map(()=>1):weights})
    const sequence=[]
    let step=p.advance(scope,null)
    while (step.request) {
      const request=step.request
      sequence.push(request.index)
      step=p.advance(scope,{...request,tokens:tokens[request.index]})
    }
    if(arm==='F') expected=step.selected
    if(arm==='A'||arm==='Q') assert.equal(step.selected,expected)
    log(arm,step.selected,sequence)
  }
}
assert.equal(csv.length,1+355*6)
for(const [name,content] of [['policy.json',JSON.stringify(policy,null,2)+'\n'],
                            ['choices.csv',csv.join('\n')+'\n']]) {
  if(process.argv[2]==='--write') writeFileSync(path(name),content,{flag:'wx'})
  else {
    assert.equal(process.argv[2],'--check')
    assert.equal(text(name),content)
  }
}
console.log('Verified all selections and read sequences before grading.')
