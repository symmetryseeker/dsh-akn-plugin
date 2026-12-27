// Separate, one-round native recipient audit. No study 04 main outcomes as input.
import {readFileSync,existsSync,mkdirSync,writeFileSync,appendFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {models,hash,grade,script,split,names} from './benchmark.mjs'
import {solve,revise,allowed,feedback,native,initial,order} from './policy.mjs'
import {request} from './experiment.mjs'

const [mode,data='.work/study03',dir='.work/study04/reverse',base]=process.argv.slice(2)
const live=mode==='live'
assert.ok(live||mode==='verify')
const transport=live?await import('./transport.mjs'):null
const ask=live?transport.backend(base):null
const path=k=>join(dir,k)
if(live)mkdirSync(dir,{recursive:true})
function freeze(k,x){
  if(live&&!existsSync(path(k)))writeFileSync(path(k),JSON.stringify(x,null,2)+'\n',{flag:'wx'})
  assert.deepEqual(JSON.parse(readFileSync(path(k),'utf8')),x)
}
const sets=split(data).map(({train,test},i)=>{
  const key=names[i]
  const prior=train.flat().flatMap(x=>[...x.practice,...x.validation]).concat(test)
  const rows=JSON.parse(readFileSync(join(data,key+'.json'),'utf8')).examples.map((x,j)=>({...x,i,key:key+'-'+j}))
  const pilot=x=>hash('aen03-bbh-v1'+x.key)
  prior.push(...rows.sort((a,b)=>pilot(a).localeCompare(pilot(b))).splice(0,18))
  const sig=t=>script(t).map(x=>i?[...x].sort().join(''):x).join(',')
  const used=new Set(prior.map(sig))
  const pool=rows.sort((a,b)=>order('reverse'+a.key,'reverse'+b.key)).filter(t=>{
    if(used.has(sig(t)))return false
    used.add(sig(t))
    return true
  })
  assert.ok(pool.length>=20)
  return {practice:pool.slice(0,4),blocks:Array.from({length:4},(_,j)=>pool.slice(4+4*j,8+4*j))}
})
const authors=[native,...models]
const config={receiver:native,authors,taskIds:JSON.parse(JSON.stringify(sets,(_,v)=>v?.key??v)),
  schema:'Single generation, no gate. Compare each author with frozen and own. Four paired batches per family, one CLI call per batch. Invalid proposals reuse frozen. Invalid batch scores zero. Descriptive only.',
  source:['benchmark','policy','experiment','transport','reverse'].map(k=>hash(readFileSync(new URL(k+'.mjs',import.meta.url),'utf8').replaceAll('\r\n','\n')))}
freeze('plan.json',config)
const records=existsSync(path('events.jsonl'))?readFileSync(path('events.jsonl'),'utf8').split('\n').filter(Boolean).map(JSON.parse):[]
const events=new Map(records.map(x=>[x.id,x]))
assert.equal(events.size,records.length)
const visited=new Set()
function add(x){appendFileSync(path('events.jsonl'),JSON.stringify(x)+'\n');events.set(x.id,x)}
function parse(s){
  try{
    const v=JSON.parse(s)
    if(Array.isArray(v)&&v.length===4&&v.every(x=>typeof x==='string'&&/^[DFR]:[a-z0-9,\s]{1,230}$/i.test(x)))return v
  }catch{}
  return ['','','','']
}
function batch(items,tip){
  const intro=solve(items[0],tip).split('Solve one task. Output only one command without explanation. ')[1].split('\nUse the actual task')[0]
  assert.ok(intro)
  return request(native,'Solve four independent tasks without tools. Return only one JSON array of four command strings in order, with no explanation. '+
    intro+'\nUse the actual tasks, never copy the examples.\n'+items.map((t,j)=>'Task '+(j+1)+'\n'+t.input).join('\n'),'batch')
}
async function call(q){
  const {id,model,kind,prompt}=q
  visited.add(id)
  if(!events.has(id)){
    assert.ok(live)
    let v
    for(let a=0;a<2;a++){
      try{v=await (model===native?transport.codex(dir,prompt):ask(model,prompt));break}
      catch(e){if(a||!e.message.startsWith('CLI incomplete'))throw e}
    }
    const output=kind==='batch'?parse(v.text):allowed(v.text)?v.text:''
    add({id,model,kind,output,inputTokens:v.input,outputTokens:v.output,tools:v.tools??false})
  }
  const x=events.get(id)
  assert.ok(x.model===model&&x.kind===kind&&!x.tools)
  return x.output
}
const tips=[]
for(const [i,s] of sets.entries()){
  const attempts=await call(batch(s.practice,initial))
  const f=feedback(s.practice,attempts)
  tips.push({i,author:'frozen',tip:initial})
  for(const author of authors){
    const q=request(author,revise(i,initial,f),'write')
    const text=await call(q)
    const id=hash(['receipt',q.id])
    if(text){
      assert.ok(allowed(text))
      visited.add(id)
      if(!events.has(id)){
        assert.ok(live)
        add(await transport.publish(dir,id,i,text))
      }
      const x=events.get(id)
      assert.ok(x.advice===text&&x.level==='H0'&&x.digest&&x.recipeHash)
    }
    tips.push({i,author,tip:text?events.get(id).advice:initial,eligible:!!text,feedback:f,proposal:q.id})
  }
  console.log('recipient practice complete',names[i])
}
freeze('frozen.json',tips)
const jobs=tips.flatMap(({i,author,tip})=>sets[i].blocks.map((items,b)=>({i,author,b,items,q:batch(items,tip)})))
const unique=[...new Map(jobs.map(j=>[j.q.id,j.q])).values()].sort((a,b)=>order(a.id,b.id))
console.log('native recipient test batches',unique.length)
let next=0
async function worker(){
  while(next<unique.length){
    await call(unique[next++])
    if(next%8===0)console.log('CLI batches issued',next)
  }
}
await Promise.all([worker(),worker()])
const rows=[]
for(const {i,author,b,items,q} of jobs){
  const v=await call(q)
  for(const [j,t] of items.entries())rows.push({i,author,b,id:q.id,item:t.key,...grade(t,v[j])})
}
assert.equal(visited.size,events.size)
freeze('scores.json',rows)
freeze('audit.json',{rows:rows.length,hash:hash(rows),events:hash([...events.values()])})
for(const author of ['frozen',...authors]){
  const xs=rows.filter(x=>x.author===author)
  console.log(author,xs.filter(x=>x.ok).length,'/',xs.length)
}
