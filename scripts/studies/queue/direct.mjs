// Recompute the complete prediction table directly from the preparation outputs.
// No AEN, Python classifier or evaluation labels. verify.mjs checks each request.
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {input,list,load,sender,peers,now,metric} from './arrays.mjs'
const get=k=>gunzipSync(readFileSync(new URL(k+'.gz',import.meta.url)))
const messages=JSON.parse(get('messages')),plans=JSON.parse(get('plans')),pred=get('pred')
const first=list(12,j=>j),own=list(18,j=>j+12),current=now.map(j=>peers[j])
const top=(ids,d,n)=>ids.slice().sort((u,v)=>d[u]-d[v]).slice(0,n)
function vote(a,ids,d){
  const actual=top(ids,d,[1,5,7,1][a])
  const weight=j=>a===2?Math.floor(1e12/(10000+d[j])):1
  return {actual,predict(y){
    const total=new Map()
    for(const j of actual)total.set(y[j],(total.get(y[j])??0)+weight(j))
    const win=Math.max(...total.values())
    return y[actual.find(j=>total.get(y[j])===win)]
  }}
}
let pos=0,checks=0,skipped=0
for(const name of Object.keys(input.meta)){
  const features=load(name,'x'),labels=load(name,'y'),queues=load(name,'q'),packets=sender(name)
  assert.deepEqual(packets,messages[name])
  for(let i=0;i<48;i++){
    const x=features.slice(i*120,(i+1)*120),y=labels.slice(i*120,(i+1)*120)
    const batch=queues.slice(64*i,64*i+64).map(q=>{
      const e=x.map(v=>metric(q,v)),l=x.map(v=>metric(q,v,1))
      return {e,l,near:top(peers,e,6),private:top(own,e,6)}
    })
    for(let a=0;a<4;a++){
      const rec=plans[name][i][a]
      const local=current.map(j=>vote(a,first,first.map(h=>metric(x[j],x[h],a===3?1:0))).predict(y))
      assert.deepEqual(local,rec.local)
      const all=batch.map(q=>vote(a,first.concat(q.near),a===3?q.l:q.e))
      assert.deepEqual(current.map(k=>batch.filter(q=>q.near.includes(k)).length),rec.hits)
      assert.deepEqual(current.map(k=>all.filter(v=>v.actual.includes(k)).length),rec.votes)
      const columns=Array(18)
      columns[2]=y
      for(let c=0;c<3;c++){
        const view=y.slice()
        for(let j=0;j<12;j++)view[current[12*c+j]]=packets[i][c][6+j][0]
        columns[3+c]=view
        const item=rec.choices[c]
        const pivot=current.map((idx,j)=>{
          if(local[j]===view[idx])return 0
          const changed=view.slice()
          changed[idx]=local[j]
          let result=0
          for(const v of all){
            if(!v.actual.includes(idx)){skipped++;continue}
            checks++
            if(v.predict(view)!==v.predict(changed))result++
          }
          return result
        })
        assert.deepEqual(pivot,item.impact)
        for(const [k,start] of Object.entries({D:6,B:9,V:12,I:15})){
          const corrected=view.slice()
          for(const j of item.requests[k])corrected[current[j]]=y[current[j]]
          columns[start+c]=corrected
        }
      }
      for(const [j,q] of batch.entries()){
        const d=a===3?q.l:q.e
        assert.equal(vote(a,first,d).predict(y),pred[pos++])
        assert.equal(vote(a,first.concat(q.private),d).predict(y),pred[pos++])
        for(let z=2;z<18;z++)assert.equal(all[j].predict(columns[z]),pred[pos++])
      }
    }
  }
}
assert.equal(pos,pred.length)
console.log('Direct & AEN agree',{predictions:pos,replayed:checks,skipped})
