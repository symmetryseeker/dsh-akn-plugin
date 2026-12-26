// Training-only feedback. Does not open keys.json, grade test items or call a model.
import {appendFileSync,readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {root,pin,plan,file,read,get,lines,hash,freeze,blind,historyJobs,testJobs,verify,hosts,logName} from './jobs.mjs'

const which=process.argv[2]
const live=process.argv.includes('--live')
if(which==='combine'){
  const pools=Array.from({length:28},(_,p)=>get('archive-'+p+'.json'))
  for(const [i,x] of pools.entries()){
    assert.equal(x.pool,i)
    assert.equal(x.schedule,plan.schedule)
    assert.equal(x.receipts.length,16)
    assert.equal(x.records.length,448)
    const published=JSON.parse(readFileSync(new URL('./archive-'+i+'.json',import.meta.url)))
    assert.equal(hash(x),published.seal)
  }
  freeze('sealed.json',{schedule:plan.schedule,pools})
  const seal={schedule:plan.schedule,seal:hash(read('sealed.json')),
    requests:hosts.map((_,i)=>hash(testJobs(i).map(j=>[j.id,j.key,j.arms])))}
  writeFileSync(new URL('./test-seal.json',import.meta.url),JSON.stringify(seal,null,2)+'\n',{flag:'wx'})
  console.log('Sealed all prompts. Publish the commitment before test inference.')
}else{
  const pool=Number(which)
  assert.ok(Number.isInteger(pool)&&pool>=0&&pool<28)
  const {pools,labels}=blind()
  const {support}=pools[pool]
  assert.equal(hash(read('membership.json')),pin.commitments.membership)
  const trainRows=new Map(get('membership.json').filter(x=>x[1]==='train'&&x[3]===pool).map(x=>[x[0],x[2]]))
  assert.equal(trainRows.size,448)
  assert.equal(hash(read('data_full.json')),pin.inputs['data_full.json'])
  const train=get('data_full.json').train
  const prior=new Map()
  const ledgers=[]
  for(const [i] of hosts.entries()){
    const tasks=historyJobs(i,pool+1).filter(j=>j.pool===pool)
    const rows=lines(logName('history',i)).filter(r=>r.id.startsWith('history/'+pool+'/'))
    const byId=new Map(rows.map(x=>[x.id,x]))
    assert.ok(tasks.length===112&&rows.length===112&&byId.size===112)
    for(const j of tasks){
      const row=byId.get(j.id)
      verify(row,j)
      prior.set(j.uid,row.answer)
    }
    ledgers.push(hash(tasks.map(j=>byId.get(j.id))))
  }
  if(pool===0){
    const report=JSON.parse(readFileSync(new URL('./first-pool.json',import.meta.url)))
    assert.deepEqual(ledgers,report.nodes.map(n=>n.orderedLedger))
  }
  const packets=[]
  for(const [i] of hosts.entries()){
    const rows=support.map((q,pos)=>({...q,pos})).filter(q=>q.node===i)
    for(let k=0;k<112;k+=28){
      const items=rows.slice(k,k+28).map(({uid,pos,text})=>{
        const [s,y]=train[trainRows.get(uid)]
        assert.equal(s.trim().replace(/\s+/g,' '),text)
        const verified=labels.indexOf(y)
        assert.ok(verified>=0&&verified<150&&prior.has(uid))
        return [pos,prior.get(uid),verified]
      })
      const payload='CLINC review. Local index, prediction, verified class. '+items.map(([p,g,v])=>p+':'+g+'>'+v).join(' | ')
      packets.push({id:hash([plan.panel,pool,i,items]),payload})
    }
  }
  const publish=live?(await import('../chronicle/exchange.mjs')).publish:null
  const log='receipts-'+pool+'.jsonl'
  const book=new Map(lines(log).map(x=>[x.id,x]))
  const todo=packets.filter(t=>!book.has(t.id))
  async function worker(){
    while(todo.length){
      const {id,payload}=todo.shift()
      assert.ok(publish,'Missing MCP read-back')
      const r=await publish(join(root,'pool-'+pool),id,payload,{family:'data-analysis',tag:'intent-review'})
      appendFileSync(file(log),JSON.stringify(r)+'\n',{flush:true})
      book.set(id,r)
    }
  }
  await Promise.all([worker(),worker()])
  assert.equal(lines(log).length,16)
  const decoded=new Map()
  const receipts=packets.map(({id,payload})=>{
    const r=book.get(id)
    assert.ok(r.advice===payload&&r.level==='H0'&&r.revision===1&&r.digest&&r.experienceId&&r.recipeHash)
    for(const [,pos,g,v] of r.advice.matchAll(/(\d+):(-?\d+)>(\d+)/g)){
      assert.ok(!decoded.has(+pos))
      decoded.set(+pos,{uid:support[+pos].uid,guess:+g,verified:+v})
    }
    return {id,digest:r.digest,recipeHash:r.recipeHash}
  })
  assert.equal(decoded.size,448)
  const records=support.map((x,i)=>decoded.get(i))
  const archive={pool,schedule:plan.schedule,ledgers,records,receipts}
  freeze('archive-'+pool+'.json',archive)
  const publicSeal={pool,schedule:plan.schedule,ledgers,records:records.length,receipts:receipts.length,seal:hash(archive)}
  const path=new URL('./archive-'+pool+'.json',import.meta.url)
  if(process.argv.includes('--write'))writeFileSync(path,JSON.stringify(publicSeal,null,2)+'\n',{flag:'wx'})
  assert.deepEqual(JSON.parse(readFileSync(path)),publicSeal)
  console.log('Verified pool',pool,records.length,'history rows and',receipts.length,'isolated H0 read-backs')
}
