// --pack verifies the private response ledgers. Default verifies public evidence.
// --rebuild also regenerates the queries and retrieval from official raw items.
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {models,hosts,datasets,hash,input,json,read,lines,archive,historyJobs,filterLesson} from './common.mjs'
import {arms,verifyPast,loadTest,build} from './route.mjs'
const out=k=>new URL('./evidence/'+k,import.meta.url)
const text=k=>readFileSync(out(k),'utf8').replaceAll('\r\n','\n')
const published=k=>JSON.parse(text(k+'.json'))
const save=(k,data)=>writeFileSync(out(k+'.json'),JSON.stringify(data,null,2)+'\n')
const pack=process.argv.includes('--pack')
const rebuild=process.argv.includes('--rebuild')
const plan=published('plan')
assert.equal(hash(plan),'ceb2d55ed63607b8e69afaa83672b5f0e233f5b2e9291cf201c35c9a88fffac7')
const full=process.argv.includes('--full')||pack
const collect=prefix=>hosts.flatMap((_,i)=>lines(prefix+'-'+i+'.jsonl'))
if(full){
  assert.deepEqual(json('plan.json'),plan)
  loadTest()
  const old=verifyPast()
  const receipts=json('seal.json')
  const publicNotes=old.map(({ds,id,owner,guess,gold,lesson})=>({ds,id,owner,guess,gold,lesson}))
  const selection=json('routes.json')
  const questionMeta=json('targets.json').map(({ds,id,node,gold})=>({ds,id,node,gold}))
  const source=collect('source').sort((a,b)=>a.id.localeCompare(b.id))
  const attempts=collect('test').sort((a,b)=>a.id.localeCompare(b.id))
  const errors=collect('errors')
  const data={receipts,publicNotes,selection,questionMeta,source,attempts,errors}
  for(const [k,v] of Object.entries(data)){
    if(pack)save(k,v)
    else assert.deepEqual(v,published(k))
  }
}
const receipts=published('receipts')
const notes=published('publicNotes')
const selection=published('selection')
const targets=published('questionMeta')
const source=published('source')
const attempts=published('attempts')
const original=f=>JSON.parse(readFileSync(new URL('../science/evidence/'+f+'.json',import.meta.url),'utf8'))
const prior=[...original('rows'),...original('single')]
assert.equal(hash(receipts),plan.prior)
assert.equal(hash(selection),plan.routes)
assert.equal(receipts.history,'27f0344db8fa2a1710b02be2e73afebba501404706f6c1481d062b2cb4a26a67')
assert.equal(new Set(notes.map(n=>n.ds+'/'+n.id)).size,416)
assert.equal(notes.length,416)
assert.equal(source.length,104)
assert.equal(new Set(source.map(x=>x.id)).size,104)
assert.equal(notes.filter(x=>x.lesson).length,receipts.count)
for(const [b,entry] of receipts.entries.entries()){
  const group=notes.slice(4*b,4*b+4)
  assert.equal(hash(group.map(r=>[r.owner,r.ds,r.id,r.guess,r.lesson])),entry.id)
  const {ds,owner}=group[0]
  const sourceCall=source.find(r=>r.id===['source',owner,ds,b%13].join('/'))
  assert.deepEqual(sourceCall.answer,group.map(r=>r.lesson))
  for(const n of group){
    const previous=prior.find(r=>r.id===n.id&&r.ds===n.ds)
    assert.equal(n.guess,previous.self[n.owner])
    assert.equal(n.gold,previous.gold)
  }
}
if(rebuild||full){
  const raw=archive()
  const orig=historyJobs(raw)
  const old=orig.flatMap(j=>{
    const s=source.find(v=>v.id===j.id)
    assert.equal(s.key,hash([models[j.node],input(j.task,'',j.node)]))
    return j.group.map((t,k)=>{
      const lesson=s.answer[k]
      if(lesson)assert.equal(lesson,filterLesson(lesson,t))
      return {...t,lesson}
    })
  })
  assert.equal(hash(old),receipts.sources)
  assert.equal(hash(read('targets.json')),plan.targets)
  const fresh=json('targets.json')
  assert.deepEqual(fresh.map(({ds,id,node,gold})=>({ds,id,node,gold})),targets)
  const rebuilt=build(old,fresh)
  assert.deepEqual(rebuilt.routes,selection)
  assert.deepEqual(rebuilt.jobs.map(j=>[j.id,hash([models[j.node],input(j.task,j.note,j.node)])]),plan.requests)
  // Removing every target label must leave every request and selected card unchanged.
  const blind=build(old,fresh.map(({gold,...fields})=>fields))
  assert.deepEqual(blind,rebuilt)
  console.log('Rebuilt all routes and prompts without target labels.')
}
assert.equal(plan.requests.length,400)
assert.equal(new Set(plan.requests.map(x=>x[0])).size,400)
assert.equal(targets.length,320)
assert.equal(selection.length,320)
assert.equal(new Set(targets.map(t=>t.id)).size,320)
const calls=new Map(attempts.map(x=>[x.key,x]))
assert.equal(calls.size,attempts.length)
assert.equal(calls.size,new Set(plan.requests.map(x=>x[1])).size)
const ledger=new Map(plan.requests)
for(const r of attempts){
  const [,node,,arm]=r.id.split('/')
  assert.equal(r.key,ledger.get(r.id))
  assert.match(r.answer,/^(?:[ABCD]{4}|----)$/)
  assert.equal(r.received,arm!=='none')
  assert.equal(r.route,['completions','messages','responses','native'][Number(node)])
}
const scores=[]
for(const ds of datasets)for(const [node] of hosts.entries()){
  const pool=notes.filter(n=>n.ds!==ds&&n.lesson)
  const subset=targets.filter(x=>x.node===node&&x.ds===ds)
  assert.equal(subset.length,40)
  for(const [index,x] of subset.entries()){
    assert.ok(!prior.some(p=>p.id===x.id))
    const b=Math.floor(index/4)
    const s=selection.find(r=>r.item===x.id&&r.ds===ds&&r.node===node)
    assert.equal(s.b,b)
    const chosen=pool.find(n=>n.id===s.network)
    assert.ok(!s.network||chosen)
    assert.ok(!s.local||pool.some(n=>n.owner===node&&n.id===s.local))
    assert.ok(!s.sham||pool.some(n=>n.id===s.sham))
    assert.ok(!s.sham||!selection.some(a=>a.ds===ds&&a.node===node&&a.b===b&&a.network===s.sham))
    const result={ds,node,b,item:x.id,gold:x.gold,localID:s.local??'',networkID:s.network??'',shamID:s.sham??'',
      author:chosen?.owner??'',overlap:s.overlap,priorResult:!chosen?'missing':chosen.guess==='-'?'invalid':chosen.guess===chosen.gold?'correct':'wrong'}
    for(const arm of arms){
      const r=calls.get(ledger.get([ds,node,b,arm].join('/')))
      assert.ok(r)
      result[arm]=r.answer[index%4]
    }
    scores.push(result)
  }
}
const keys=Object.keys(scores[0])
const csv=[keys.join(','),...scores.map(r=>keys.map(k=>r[k]).join(','))].join('\n')+'\n'
if(pack)writeFileSync(out('scores.csv'),csv)
else assert.equal(text('scores.csv')===csv,true,'Score table changed')
console.log('Verified',notes.length,'past episodes,',targets.length,'unique targets,',attempts.length,'test responses')
