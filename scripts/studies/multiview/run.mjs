import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {prepareViewReview} from '../../../dist/client.js'

const path=f=>new URL(f,import.meta.url)
const text=f=>readFileSync(path(f),'utf8').replaceAll('\r\n','\n')
const sha=x=>createHash('sha256').update(x).digest('hex')
const key=x=>'sha256:'+sha(JSON.stringify(x))
const lock=JSON.parse(text('inputs.json'))
for(const [name,h] of Object.entries(lock.files)) assert.equal(sha(text(name)),h,name)
assert.equal(Object.keys(lock.archives).length,8)
const flag=process.argv[2]
if(flag==='--verify') {
  console.log('Verified multiview registration')
  process.exit(0)
}
assert.ok(['--blind','--check'].includes(flag))
const range=n=>Array.from({length:n},(_,i)=>i)
const sum=xs=>xs.reduce((a,b)=>a+b,0)
const top=xs=>xs.indexOf(Math.max(...xs))
const weights=[]
for(let a=1;a<=6;a++) for(let b=1;b<8-a;b++) weights.push([a,b,8-a-b])
const get=(messages,id)=>messages[Math.floor(id/3)][id%3]
const penalty=(w,n)=>n*128**2*sum(w.map(x=>(3*x-8)**2))
const arms='OPAFSKZC'
const uniform=[1,1,1]
function choose(panel) {
  const {size,views,calibration:labels,messages}=panel
  const v=range(views),idx=range((views+1)*3)
  const gram=idx.map(()=>idx.map(()=>0))
  for(const [row,y] of labels.entries()) {
    const errors=idx.map(id=>get(messages[row],id).map((q,c)=>q-(c===y?4096:0)))
    for(const i of idx)for(const j of idx) {
      let d=0
      for(let k=0;k<size;k++) d+=errors[i][k]*errors[j][k]
      gram[i][j]+=d
    }
  }
  const champions=range(views+1).map(i=>{
    const a=[3*i,3*i+1,3*i+2]
    return a.reduce((x,y)=>gram[x][x]<=gram[y][y]?x:y)
  })
  const fit=triples=>{
    let best=null
    for(const ids of triples)for(const w of weights) {
      let score=penalty(w,labels.length)
      for(let j=0;j<3;j++) for(let k=0;k<3;k++) score+=w[j]*w[k]*gram[ids[j]][ids[k]]
      if(!best||score<best.score) best={ids,w,score}
    }
    return best
  }
  const plans=v.map(i=>{
    const o=champions[i]
    const triples=[]
    for(const j of v) for(const k of v) if(j!==i&&k!==i&&j<k)
      triples.push([o,champions[j],champions[k]])
    const A=fit(triples)
    const P=fit([[o,...[3*i,3*i+1,3*i+2].filter(q=>q!==o)]])
    const K=fit([A.ids.map(q=>3*Math.floor(q/3)+2)])
    return {A,P,K}
  })
  return {champions,plans}
}
function pool(row,o,ids,w) {
  const scores=get(row,ids[0]).map((_,c)=>sum(ids.map((id,k)=>w[k]*get(row,id)[c])))
  const winner=top(scores)
  return 2*scores[winner]>3*scores[o]?winner:o
}

function replay(panel,meta) {
  const {name,views,size,messages,calibration}=panel
  const [_,n,h,t]=meta.counts
  assert.equal(calibration.length,n)
  assert.equal(messages.length,n+h+t)
  assert.equal(size,meta.classes)
  assert.equal(views,meta.dims.length)
  const {champions,plans}=choose(panel)
  const tag={scope:key(lock),revision:key(lock.files),task:key(name),classes:key([name,size])}
  const origins=range(views).map(i=>key([name,i]))
  const ids=champions.slice(0,views)
  const reviews=plans.map(({A})=>prepareViewReview({...tag,size,
    channels:A.ids.map((q,k)=>({origin:origins[Math.floor(q/3)],method:q%3,weight:A.w[k]}))}))
  const choices=messages.slice(n).map((row,j)=>{
    const state={...tag,item:key([name,j])}
    const read=(origin,method)=>({...state,origin,method,units:row[origins.indexOf(origin)][method]})
    return plans.map(({A,P,K},i)=>{
      const {original:o,answer:a}=reviews[i].decide(read(origins[i],ids[i]%3),()=>state,read)
      const act=p=>pool(row,o,p.ids,p.w)
      assert.equal(a,act(A))
      return [o,act(P),a,pool(row,o,A.ids,uniform),
        pool(row,o,[ids[i],ids[(i+1)%views],ids[(i+2)%views]],uniform),
        act(K),pool(row,o,ids,ids.map(()=>1)),top(get(row,champions[views]))]
    })
  })
  reviews.forEach(p=>p.retire())
  return {champions,plans,choices}
}
const result={}
for(const meta of lock.datasets) {
  const raw=text('panels/'+meta.name+'.json')
  const panel=JSON.parse(raw)
  assert.equal(panel.name,meta.name)
  result[meta.name]={digest:sha(raw),...replay(panel,meta)}
}
const blob=JSON.stringify({arms,result})+'\n'
if(flag==='--blind') writeFileSync(path('blind.json'),blob,{flag:'wx'})
else assert.equal(text('blind.json'),blob)
console.log('Verified all multiview plans, probabilities and ungraded choices')
