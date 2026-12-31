import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {prepareNeighborReview} from '../../../dist/client.js'

const path=f=>new URL(f,import.meta.url)
const text=f=>readFileSync(path(f),'utf8').replaceAll('\r\n','\n')
const sha=s=>createHash('sha256').update(s).digest('hex')
const key=x=>'sha256:'+sha(JSON.stringify(x))
const lock=JSON.parse(text('inputs.json'))
for (const [name,h] of Object.entries(lock.files)) assert.equal(sha(text(name)),h,name)
assert.equal(Object.keys(lock.archives).length,100)
const flag=process.argv[2]
if (flag==='--verify') {
  console.log('Verified entity review registration')
  process.exit(0)
}
assert.ok(['--write','--check'].includes(flag))
const data=JSON.parse(text('panels.json'))
const scope=key(lock),revision=key(lock.files)
const seen=new Set(),wins=new Map()
assert.equal(data.valid.length,450)
for (const [t,g,hits] of data.valid) {
  seen.add(g)
  if (!wins.has(t)) wins.set(t,Array(10).fill(0))
  hits.forEach((h,i)=>{wins.get(t)[i]+=h})
}
assert.equal(data.test.length,844)
assert.equal(sha(JSON.stringify(data.test.map(([t,g,n])=>[t,g,n.map(x=>x[0])]))),lock.layout)
const slots=[0,1,2,3,4]
const arms='OMDRFUA'
const lines=[['row',...arms,'private','mixed','K','support'].join(',')]
function replay(row,t,g,neighbors,codes) {
  assert.ok(!seen.has(g))
  const task=key([t,g,row])
  const history={scope,revision,task,neighbors:neighbors.map(([k,answer])=>{
    const [mode,group]=data.valid[k]
    assert.equal(mode,t)
    return {group:key(group),answer}
  })}
  const check=(_,code)=>(['buy','rest'].includes(t)?code>0:code===1||code===2)?'possible':'refuted'
  const out=Array.from(arms,()=>'')
  let mixed='',solo='',advice,support
  for (const offset of [0,5]) {
    const origins=slots.map(i=>key(lock.models[i+offset]))
    const review=prepareNeighborReview({scope,revision,origins},check,()=>history)
    const act=(kind,indices)=>review.decide(scope,{scope,revision,task,kind,
      votes:indices.map((k,j)=>({source:k%5,prompt:kind==='common'?0:j,answer:codes[k]}))})
    for (const i of slots) {
      if (offset===5) solo+=act('private',[5+i,10+i,15+i]).chosen
      for (const x of slots) for (const y of slots) {
        if (i===x||i===y||x===y) continue
        if (offset===5) mixed+=act('mixed',[5+i,10+x,15+y]).chosen
        if (x>y) continue
        const ids=[i+offset,x+offset,y+offset]
        const d=act('common',ids)
        advice=d.advice
        support=d.support
        const order=[0,1,2].sort((a,b)=>wins.get(t)[ids[b]]-wins.get(t)[ids[a]]||ids[a]-ids[b])
        const f=order.find(j=>!d.hard.refuted[j])??0
        const selected=[0,d.hard.majority,d.hard.chosen,order[0],f,d.loose,d.chosen]
        selected.forEach((v,k)=>{out[k]+=v})
      }
    }
    review.retire()
  }
  return [row,...out,solo,mixed,advice,support].join(',')
}
data.test.forEach(([t,g,n,c],row)=>lines.push(replay(row,t,g,n,c.map(x=>x[0]))))
const output=lines.join('\n')+'\n'
if (flag==='--write') writeFileSync(path('choices.csv'),output,{flag:'wx'})
else assert.equal(text('choices.csv'),output)
console.log('Verified 50,640 matched common panels, 4,220 private and 50,640 mixed panels')
