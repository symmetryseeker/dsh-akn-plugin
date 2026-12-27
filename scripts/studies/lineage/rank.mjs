// Restore only public training and test text. Keep the scorer out of ranking.
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {createEpisodeIndex,compareHits} from '../../../packages/client/src/history.ts'
import {data,hash} from '../intent/design.mjs'
const here=new URL('./',import.meta.url)
const read=f=>readFileSync(new URL('../intent/evidence/'+f,here),'utf8').replaceAll('\r\n','\n')
const old=read('retrieval.csv').trim().split('\n').slice(1)
const prior=JSON.parse(read('support.json'))
const {items}=data()
const skip=new Set('a an the i my on in to from is are it with do can you me what how of for and this that'.split(' '))
const terms=text=>(text.toLowerCase().match(/[a-z0-9]+/g)??[]).filter(w=>!skip.has(w))
const index=createEpisodeIndex(items.map(({id,node,text})=>{
  assert.equal(prior.find(x=>x.id===id).node,node)
  return {key:String(id),source:String(node),terms:terms(text)}
}))
const values=data(true).items.map(({id,text})=>{
  const top=[0,1,2,3].map(node=>index.rank(terms(text),[String(node)]).slice(0,2))
  const best=top.flat().sort(compareHits)[0]
  const [idx,who,,local,network]=old[id].split(',')
  assert.ok(+idx===id&&+who===id%4)
  assert.equal(top[+who][0]?.key??'',local)
  assert.equal(best?.key??'',network)
  return [id,...top.flatMap(x=>[0,1].flatMap(k=>x[k]?[x[k].key,Math.round(x[k].score*1e9)]:['','']))]
})
const keys=['id',...[0,1,2,3].flatMap(n=>[1,2].flatMap(r=>['id','weight'].map(f=>'n'+n+'r'+r+f)))]
const csv=[keys,...values].map(row=>row.join(',')).join('\n')+'\n'
const file=new URL('ranks.csv',here)
if(process.argv.includes('--write'))writeFileSync(file,csv)
assert.equal(hash(readFileSync(file,'utf8').replaceAll('\r\n','\n')),hash(csv))
console.log('Verified both prior winners for',values.length,'rankings',hash(csv))
