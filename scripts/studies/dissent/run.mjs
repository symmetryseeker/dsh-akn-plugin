import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {prepareDissentReview} from '../../../dist/client.js'
import {classify} from './conditions.mjs'

const path=f=>new URL(f,import.meta.url)
const text=f=>readFileSync(path(f),'utf8').replaceAll('\r\n','\n')
const sha=s=>createHash('sha256').update(s).digest('hex')
const key=x=>'sha256:'+sha(JSON.stringify(x))
const lock=JSON.parse(text('inputs.json'))
for (const [name,h] of Object.entries(lock.files)) assert.equal(sha(text(name)),h,name)
assert.equal(Object.keys(lock.archives).length,60)
const flag=process.argv[2]
if (flag==='--verify') {
  console.log('Verified dissent registration')
  process.exit(0)
}
assert.ok(['--write','--check'].includes(flag))
const data=JSON.parse(text('panels.json'))
const seen=new Set()
const wins=lock.modes.map(()=>lock.models.map(()=>0))
for (const [mode,g,, ,cells] of data.valid) {
  seen.add(g)
  for (let i=0;i<10;i++) wins[mode][i]+=cells[i][2]
}
assert.equal(seen.size,485)
assert.equal(data.test.length,1545)
const arms='OMGCDRFH'
const header=['mode','group',...arms,'private','mixed']
const lines=[header.join(',')]
const scope=key(lock),revision=key(lock.files)
const slots=[0,1,2,3,4]
for (const [mode,g,input,,cells] of data.test) {
  assert.ok(!seen.has(g))
  const task=key([mode,g,input])
  const checks=new Map()
  for (const [code,seq] of cells) checks.set(code,classify(mode,input,seq))
  const out=Array.from(arms,()=>'')
  let mixed='',solo=''
  for (const offset of [0,5]) {
    const origins=slots.map(i=>key(lock.models[i+offset]))
    const make=syntax=>prepareDissentReview({scope,revision,origins},(q,answer)=>{
      assert.equal(q,task)
      const reason=checks.get(answer)
      assert.ok(reason)
      return reason==='possible'||(syntax&&reason!=='syntax')?'possible':'refuted'
    })
    const full=make(false),format=make(true)
    const query=(kind,indices)=>({scope,revision,task,kind,votes:indices.map((k,j)=>({
      source:k%5,prompt:kind==='common'?0:j,answer:cells[k][0]}))})
    for (const i of slots) {
      if (offset===5) solo+=full.decide(scope,query('private',[5+i,10+i,15+i])).chosen
      for (const x of slots) for (const y of slots) {
        if (i===x||i===y||x===y) continue
        if (offset===5) mixed+=full.decide(scope,query('mixed',[5+i,10+x,15+y])).chosen
        if (x>y) continue
        const ids=[i+offset,x+offset,y+offset]
        const q=query('common',ids)
        const d=full.decide(scope,q),c=format.decide(scope,q)
        const order=[0,1,2].sort((a,b)=>wins[mode][ids[b]]-wins[mode][ids[a]]||ids[a]-ids[b])
        const first=order.find(j=>!d.refuted[j])??0
        const expanded=d.refuted[0]?first:0
        const selected=[0,d.majority,d.veto,c.chosen,d.chosen,order[0],first,expanded]
        selected.forEach((v,k)=>{out[k]+=v})
      }
    }
    full.retire()
    format.retire()
  }
  lines.push([mode,g,...out,solo,mixed].join(','))
}
for (const [name,raw] of [['choices.csv',lines.join('\n')],['wins.json',JSON.stringify(wins)]]) {
  if (flag==='--write') writeFileSync(path(name),raw+'\n',{flag:'wx'})
  else assert.ok(text(name)===raw+'\n',name)
}
console.log('Replayed 92700 common panels, 7725 private and 92700 mixed panels')
