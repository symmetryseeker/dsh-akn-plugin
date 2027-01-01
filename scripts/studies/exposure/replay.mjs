import {readFileSync, writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {prepareExposureReview} from '../../../dist/client.js'

const file=name=>new URL(name,import.meta.url)
const rows=readFileSync(file('signals.jsonl'),'utf8').trim().split('\n').map(x=>JSON.parse(x))
// Provider-group IDs for Opus, Sonnet, Flash, 3.5, 4o, Llama.
const group=[1,1,2,3,3,4]
const pool=[0,2,4,5]
const id=n=>'sha256:'+String(n).padStart(64,'0')
const answer=n=>n===0?null:id(n+100)
const slot=(prior,post,model,peers,tag,exposure)=>{
  const receiver=id(group[model])
  const reviewers=peers.map(j=>id(group[j]))
  const decide=prepareExposureReview({...tag,receiver,reviewers,exposure})
  const pair={...tag,receiver,prior:answer(prior[model]),contextual:answer(post[model])}
  const ballot=exposure==='before'?prior:post
  const result=decide(pair,()=>tag,reviewer=>{
    const j=peers[reviewers.indexOf(reviewer)]
    return {...tag,reviewer,record:id(50+j),exposure,answer:answer(ballot[j])}
  })
  return {pick:{prior:'P',contextual:'C',missing:'-'}[result.choice],reads:result.reads}
}

function decideAll(item,i,prior,post) {
  const tag={scope:id(90),item:id(10000+item),revision:id(20000+i)}
  return group.map((family,m)=>{
    const peers=pool.filter(j=>group[j]!==family)
    const d=slot(prior,post,m,peers,tag,'before')
    const e=slot(prior,post,m,peers,tag,'same')
    assert.equal(d.reads,e.reads)
    if(!d.reads) return d.pick.repeat(4)
    const choices=[post[m],prior[m],...peers.map(j=>prior[j])]
    const counts=choices.map(key=>key?choices.filter(s=>s===key).length:0)
    const open=['C','P',...peers.map(String)][counts.indexOf(Math.max(...counts))]
    const first=prior[peers[0]]===prior[m]?'P':'C'
    return d.pick+e.pick+open+first
  }).join('')
}

const decisions=[]
for(const [item,,,prior,variants] of rows) {
  for(const [i,post] of variants) {
    assert.equal(decisions[i],undefined)
    decisions[i]=decideAll(item,i,prior,post)
  }
}
assert.equal(decisions.length,8519)
assert.equal(decisions.filter(x=>x?.length===24).length,8519)
const result=decisions.join('\n')+'\n'
if(process.argv.includes('--check')) {
  assert.equal(readFileSync(file('choices.txt'),'utf8').replaceAll('\r\n','\n'),result)
} else {
  writeFileSync(file('choices.txt'),result)
}
console.log('Rebuilt '+decisions.length*6+' exposure decisions without correctness fields')
