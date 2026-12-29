// Independent retrieval from the prepared features and public TRAIN labels.
// No labels from TEST, no AEN store and no Python decision code.
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

const read=k=>readFileSync(new URL(k,import.meta.url))
const hash=b=>createHash('sha256').update(b).digest('hex')
const sources=JSON.parse(read('inputs.json')).sources
const pred=gunzipSync(read('pred.gz')), packets=JSON.parse(gunzipSync(read('messages.gz')))
const routes=JSON.parse(read('routes.json'))
const list=(n,f)=>Array.from({length:n},(_,j)=>f(j))
const order=ds=>Array.from(ds.keys()).sort((a,b)=>ds[a]-ds[b]||a-b)
const ids=list(54,j=>42+30*Math.floor(j/18)+j%18)
function dist(x,z,kind) {
  let total=0
  for(let i=0;i<x.length;i++) {
    const delta=x[i]-z[i]
    total+=kind===2?-x[i]*z[i]:kind===1?Math.abs(delta):delta*delta
  }
  return total
}

function vote(a,cost,labels) {
  if(a===0||a===3) return labels[cost.indexOf(Math.min(...cost))]
  const top=order(cost).slice(0,a===1?5:7)
  const weights=new Map()
  for(const i of top) {
    const y=labels[i]
    const w=a===1?1:Math.floor(1e12/(10000+cost[i]))
    weights.set(y,(weights.get(y)??0)+w)
  }
  const best=Math.max(...weights.values())
  return labels[top.find(i=>weights.get(labels[i])===best)]
}

let head=0,checks=0
for(const [name,packet] of Object.entries(packets)) {
  const ref=sources[name]
  const raw=readFileSync('.work/study54/'+name+'.bin')
  const y=Array.from(readFileSync('.work/study54/'+name+'.y'))
  assert.equal(hash(raw),ref.features)
  assert.equal(hash(Buffer.from(y)),ref.classes)
  const L=ref.length
  const x=list(120+ref.unique,j=>{
    const row=new Int16Array(L)
    for(let k=0;k<L;k++) row[k]=raw.readInt16LE(2*(L*j+k))
    return row
  })
  const proposals=ids.map((id,j)=>{
    const s=Math.floor(j/18), start=(s+1)*30
    const costs=x.slice(start,start+12).map(t=>dist(x[id],t,s))
    const z=y[start+costs.indexOf(Math.min(...costs))]
    assert.deepEqual([s,id,z,y[id]],packet[s][j%18])
    return z
  })
  const views=list(3,c=>ids.map((id,j)=>Math.floor(j/18)===c&&j%18>=6?proposals[j]:y[id]))
  const seed=x.slice(0,12), initial=y.slice(0,12)
  const checksByModel=list(4,a=>ids.map((id,j)=>{
    if(j%18<6) return -1
    const z=vote(a,seed.map(t=>dist(t,x[id],a===3?1:0)),initial)
    assert.equal(z,routes[name].checks[a][Math.floor(j/18)*12+j%18-6])
    return z
  }))
  for(let j=0;j<ref.unique;j++) {
    const q=x[120+j]
    const euclid=x.slice(0,120).map(z=>dist(q,z,0))
    const l1=x.slice(0,120).map(z=>dist(q,z,1))
    const local=order(euclid.slice(12,30)).slice(0,6).map(i=>i+12)
    const nearest=order(ids.map(id=>euclid[id])).slice(0,6)
    for(let a=0;a<4;a++) {
      const metric=a===3?l1:euclid
      const base=metric.slice(0,12)
      const at=head+125*(a*ref.unique+j)
      function match(column,value) {
        if(value!==pred[at+column]) throw Error('Prediction mismatch '+[name,j,a,column])
        checks++
      }
      match(0,vote(a,base,initial))
      match(1,vote(a,base.concat(local.map(id=>metric[id])),initial.concat(local.map(id=>y[id]))))
      for(let c=0;c<3;c++) {
        const view=views[c]
        function classify(which) {
          return vote(a,base.concat(which.map(r=>metric[ids[r]])),initial.concat(which.map(r=>view[r])))
        }
        const plain=classify(nearest)
        match(2+c,plain)
        const conflict=checksByModel[a].map((z,i)=>z!==-1&&z!==view[i])
        function select(h,rotation) {
          const cost=ids.map((id,t)=>{
            const s=Math.floor(t/18), p=t%18
            if(p<6 || (h!==-1&&s!==h)) return euclid[id]
            if(rotation===-1) return Infinity
            const r=s*18+6+(p-6-rotation+12)%12
            return euclid[id]*(conflict[r]?2:1)
          })
          return classify(order(cost).slice(0,6))
        }
        match(5+c,select(-1,0))
        for(let h=0;h<3;h++) {
          const active=routes[name].errors[h]>=2
          match(8+3*c+h,active?select(h,-1):plain)
          for(let m=0;m<12;m++)
            match(17+12*(3*c+h)+m,active?select(h,m):plain)
        }
      }
    }
  }
  head+=ref.unique*500
  console.log(name,checks)
}
assert.equal(checks,pred.length)
console.log('Reproduced all',checks,'columns directly from the prepared panel')
