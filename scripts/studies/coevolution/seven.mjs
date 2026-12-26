// Exploratory extension after ceiling on reverse.mjs. No new strategy fitting.
import {mkdirSync,readFileSync,writeFileSync,existsSync,appendFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {hash,script} from './benchmark.mjs'
import {native,allowed,initial,order} from './policy.mjs'
import {request} from './experiment.mjs'

const [mode,data='.work/study03',root='.work/study04']=process.argv.slice(2)
const live=mode==='live'
assert.ok(live||mode==='verify')
const tr=live?await import('./transport.mjs'):null
const dir=join(root,'seven')
const path=k=>join(dir,k)
if(live)mkdirSync(dir,{recursive:true})
function freeze(k,x){
  if(live&&!existsSync(path(k)))writeFileSync(path(k),JSON.stringify(x,null,2)+'\n',{flag:'wx'})
  assert.deepEqual(JSON.parse(readFileSync(path(k),'utf8')),x)
}
const text=readFileSync(join(data,'tracking_shuffled_objects_seven_objects.json'),'utf8')
assert.equal(hash(text),'b59fd05b850c37cf57cb514ae1e6975c00b1638ade2291722056b2af3c54084d')
const ids='ABCDEFG'
const norm=k=>[...k].sort().join('')
export function mark(t,raw){
  const match=/^([DFR]):([A-G,]+)$/.exec(raw.toUpperCase().replace(/\s+/g,''))
  const mode=match?.[1]??'?',value=match?.[2]??''
  const ops=value.split(',')
  if(mode==='R')ops.reverse()
  let pred=null,faithful=false
  if(mode==='D'&&/^[A-G]$/.test(value))pred=value
  if(['F','R'].includes(mode)&&ops.length<=35&&ops.every(v=>/^[A-G]{2}$/.test(v)&&v[0]!==v[1])){
    const state=[...ids]
    for(const pair of ops){
      const [a,b]=[...pair].map(x=>ids.indexOf(x))
      ;[state[a],state[b]]=[state[b],state[a]]
    }
    pred=state[ids.indexOf(t.ask)]
    faithful=ops.map(norm).join()===t.ops.map(norm).join()
  }
  const goal=t.target[1]
  return {mode,pred,goal,valid:!!pred,ok:goal===pred,faithful}
}
const pilot='aen-cross-03-followup-seven-redux'
const rows=JSON.parse(text).examples.map((x,k)=>{
  const t={...x,i:1,key:k,ask:x.input.split('At the end of the ').at(-1).split(', ')[1][0]}
  t.ops=script(t)
  assert.ok(t.ops.length===7&&mark(t,'F:'+t.ops.join()).ok&&mark(t,'R:'+t.ops.slice().reverse().join()).ok)
  return t
}).sort((a,b)=>hash(pilot+a.key).localeCompare(hash(pilot+b.key)))
const signature=t=>t.ops.map(norm).join()
const seen=new Set(rows.splice(0,36).map(signature))
const sample=rows.sort((a,b)=>order('seven'+a.key,'seven'+b.key)).filter(t=>{
  const sig=signature(t)
  if(seen.has(sig))return false
  seen.add(sig)
  return true
}).slice(0,40)
assert.equal(sample.length,40)
const tips=JSON.parse(readFileSync(join(root,'reverse','frozen.json'),'utf8'))
  .filter(x=>x.i===1).map(({author,tip})=>({author,tip}))
assert.equal(tips.length,5)
for(const x of tips)assert.ok(x.author==='frozen'?x.tip===initial:allowed(x.tip))
tips.push({author:'manual-F',tip:'F: Encode all swap pairs in chronological order using initials and check each pair before submitting.'})
const config={native,source:['benchmark','experiment','policy','transport','seven'].map(k=>hash(readFileSync(new URL(k+'.mjs',import.meta.url),'utf8').replaceAll('\r\n','\n'))),
  reason:'Ceiling in native recipient audit. Exploratory paired test of five-object tips unchanged on seven objects. One additional fixed simulator suggestion. No tuning.',tips,items:sample.map(t=>t.key),data:hash(text)}
freeze('plan.json',config)
const jobs=tips.flatMap(({author,tip})=>Array.from({length:10},(_,b)=>{
  const items=sample.slice(4*b,4*b+4)
  const prompt='Solve four independent tasks without tools. Output only a JSON array of four command strings in order without explanation. D: followed by one option letter A through G submits a direct answer. F: runs a deterministic simulator on comma-separated operations in chronological order. R: runs it on operations listed in reverse chronological order. The simulator knows the initial assignments and queried person. Encode only swapping pairs using name initials. Format examples D:G or F:AB,DE. Do not copy the examples.\nOptional advice: '+tip+'\n'+items.map((t,j)=>'Task '+(j+1)+'\n'+t.input).join('\n')
  return {author,b,items,...request(native,prompt,'batch')}
})).sort((a,b)=>order(a.id,b.id))
const entries=existsSync(path('calls.jsonl'))?readFileSync(path('calls.jsonl'),'utf8').split('\n').filter(Boolean).map(JSON.parse):[]
const calls=new Map(entries.map(x=>[x.id,x]))
assert.equal(entries.length,calls.size)
let cursor=0
async function work(){
  while(cursor<jobs.length){
    const {id,prompt}=jobs[cursor++]
    if(calls.has(id))continue
    assert.ok(live)
    const v=await tr.codex(dir,prompt).catch(e=>{if(e.message==='CLI incomplete')return tr.codex(dir,prompt);throw e})
    let output=[]
    try{
      const xs=JSON.parse(v.text)
      if(Array.isArray(xs)&&xs.length===4&&xs.every(x=>typeof x==='string'&&/^[DFR]:[A-Z0-9,\s]{1,230}$/i.test(x)))output=xs
    }catch{}
    if(!output.length)output=['','','','']
    const x={id,model:native,input:v.input,outputTokens:v.output,tools:v.tools,output}
    appendFileSync(path('calls.jsonl'),JSON.stringify(x)+'\n')
    calls.set(id,x)
    if(calls.size%10===0)console.log('native CLI batches',calls.size,'/',jobs.length)
  }
}
await Promise.all([work(),work()])
assert.equal(calls.size,jobs.length)
const scores=jobs.flatMap(({id,items,b,author})=>{
  const c=calls.get(id)
  assert.ok(!c.tools&&c.model===native&&c.output.length===4)
  return items.map((t,j)=>({id,author,b,item:t.key,...mark(t,c.output[j])}))
})
freeze('scores.json',scores)
freeze('audit.json',{scores:hash(scores),calls:hash([...calls.values()])})
for(const {author} of tips){
  const xs=scores.filter(x=>x.author===author)
  console.log(author,'correct',xs.filter(x=>x.ok).length,'/ 40, exact',xs.filter(x=>x.faithful).length,'direct',xs.filter(x=>x.mode==='D').length)
}
