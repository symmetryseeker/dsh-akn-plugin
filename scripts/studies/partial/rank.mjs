import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {createEpisodeIndex} from '../../../packages/client/src/history.ts'
import {hash} from '../science/design.mjs'

function privateInput(k,pin){
  const raw=readFileSync(new URL('../../../.work/'+k,import.meta.url),'utf8')
  assert.equal(hash(raw),pin)
  return JSON.parse(raw)
}
const {train}=privateInput('study16/bank.json','3e1d0af9858852cff74242399c847868bbe3e777ca20e6356f5cd80618a5700d')
const targets=privateInput('study17/targets.json','2a9a4889b7246b8735ca93ab5073da063fa9e2743016b21349436da0a358b8f1')
const stop=new Set('a an the i my on in to from is are it with do can you me what how of for and this that'.split(' '))
const words=x=>(x.toLowerCase().match(/[a-z0-9]+/g)??[]).filter(k=>!stop.has(k))
const history=[],labels=new Map(),nodes=['0','1','2','3']
const rows=[['epoch','id','receiver','gold',...nodes.flatMap(n=>['id','score','label'].map(k=>n+'_'+k))]]
const past=readFileSync(new URL('../drift/bank.csv',import.meta.url),'utf8').trim().split(/\r?\n/).slice(1)
  .map(s=>s.split(',')).filter(r=>r[1]==='probe')
assert.equal(past.length,512)
for(let t=0;t<16;t++){
  const tranche=train.slice(224*t,224*(t+1))
  for(const [i,[id,x,y]] of tranche.slice(0,192).entries()){
    history.push({key:String(id),source:String(i%4),terms:words(x)})
    labels.set(String(id),y)
  }
  const index=createEpisodeIndex(history)
  function rank(x){
    const q=words(x)
    return nodes.flatMap(n=>{
      const top=index.rank(q,[n])[0]
      return top?[top.key,String(Math.round(top.score*1e9)),String(labels.get(top.key))]:['-1','0','-1']
    })
  }
  for(const [i,[id,x]] of tranche.slice(192).entries()){
    const old=past[t*32+i]
    assert.equal(old[2],String(id))
    assert.deepEqual(rank(x),nodes.flatMap(n=>old.slice(5+6*n,8+6*n)))
  }
  for(const [i,[id,x,y]] of targets.slice(t*192,(t+1)*192).entries()){
    assert.ok(!labels.has(String(id)))
    rows.push([t,id,i%4,y,...rank(x)])
  }
}
const raw=rows.map(r=>r.join(',')).join('\n')+'\n'
const dest=new URL('targets.csv',import.meta.url)
if(process.argv.includes('--write'))writeFileSync(dest,raw,{flag:'wx'})
assert.equal(hash(readFileSync(dest,'utf8').replaceAll('\r\n','\n')),hash(raw))
console.log('Verified 512 historic probes and',rows.length-1,'held-out rows',hash(raw))
