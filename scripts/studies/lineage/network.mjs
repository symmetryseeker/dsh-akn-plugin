// A fixed-size logical protocol in an authorized, already synchronized replica.
// Local row IDs index immutable revisions. No raw utterance travels on an edge.
import assert from 'node:assert/strict'
import {distinctRevisions} from '../../../packages/client/src/relay.ts'
export const policies=['direct','same','relay','unique','withdraw','directWithdraw']
export const comparisons={relay:'direct',unique:'direct',withdraw:'direct',same:'direct',directWithdraw:'direct',
  deduplication:'relay',feedback:'unique',matchedFeedback:'directWithdraw'}
export const receiver={deduplication:'unique',feedback:'withdraw',matchedFeedback:'withdraw'}
const empty=new Set()
function frame(id,from,to,rank,replies){
  const buf=Buffer.alloc(192)
  buf.writeUInt32LE(id,0)
  buf[4]=from;buf[5]=to;buf[6]=rank
  assert.ok(replies.length<=2)
  for(const [j,x] of replies.entries()){
    if(!x)continue
    const off=64+64*j
    buf[off]=1
    buf[off+1]=x.owner
    buf.writeUInt32LE(x.id,off+2)
    buf.writeDoubleLE(x.w,off+6)
    buf[off+14]=1 // immutable archive revision
  }
  return buf
}
function decode(buf){
  return [64,128].map(k=>buf[k]?{
    owner:buf[k+1],id:buf.readUInt32LE(k+2),w:buf.readDoubleLE(k+6),rev:buf[k+14]
  }:null)
}
export function routes(id,shards){
  const r=id%4,a=(r+1)%4,b=(r+3)%4,c=(r+2)%4
  const direct=[frame(id,r,a,1,[shards[a][0]]),frame(id,r,b,1,[shards[b][0]]),
    frame(id,r,c,1,[shards[c][0]]),frame(id,r,c,2,[shards[c][1]])]
  const via=[a,b].map(n=>frame(id,n,c,1,[shards[c][0]]))
  const returned=[a,b].map((n,i)=>frame(id,r,n,1,[shards[n][0],decode(via[i])[0]]))
  // Exploratory extension, after the preregistered six-way replay. Assign
  // different upstream ranks before sending, not two copies of rank one.
  const splitVia=[a,b].map((n,i)=>frame(id,n,c,i+1,[shards[c][i]]))
  const splitReturn=[a,b].map((n,i)=>frame(id,r,n,i+1,[shards[n][0],decode(splitVia[i])[0]]))
  const padded=[...direct.slice(0,3),frame(id,r,c,0,[])]
  for(const all of [direct,padded,[...via,...returned],[...splitVia,...splitReturn]])
    assert.equal(all.reduce((n,t)=>n+t.byteLength,0),768)
  const delivered=frames=>[shards[r][0],...frames.flatMap(decode)].filter(Boolean)
  const split=[shards[r][0],...splitReturn.flatMap(decode)]
  assert.deepEqual(split.filter(Boolean).sort((x,y)=>x.id-y.id),delivered(direct).sort((x,y)=>x.id-y.id))
  return {direct:delivered(direct),same:delivered(padded),relay:delivered(returned),split}
}
export function classify(items,drop=empty,deduplicate=false){
  const kept=deduplicate?distinctRevisions(items,drop):items
  const counts=new Map()
  let prediction=-1,score=0
  for(const x of kept){
    const y=x.label
    const w=(counts.get(y)??0)+x.w
    counts.set(y,w)
    if(w>score||w===score&&y<prediction){score=w;prediction=y}
  }
  return {prediction,counts,kept}
}
export function decide(paths,book,dropped){
  const resolve=xs=>xs.map(({id,w,owner,rev})=>{
    const r=book.get(id)
    assert.ok(r.owner===owner&&rev===1)
    return {...r,w}
  })
  const a=resolve(paths.direct),b=resolve(paths.relay)
  const same=classify(resolve(paths.same))
  const unique=classify(b,empty,true)
  assert.equal(same.prediction,unique.prediction)
  assert.equal(same.counts.size,unique.counts.size)
  for(const [y,w] of same.counts)assert.equal(w,unique.counts.get(y))
  const relay=classify(b)
  // A repeated record can only switch the decision to the duplicated label.
  const repeated=b.find((x,i)=>b.some((y,j)=>j<i&&x.revisionKey===y.revisionKey))
  if(!repeated)assert.equal(relay.prediction,unique.prediction)
  else{
    const y=repeated.label,k=unique.prediction
    const margin=unique.counts.get(k)-unique.counts.get(y)
    const wins=repeated.w>margin||(repeated.w===margin&&y<k)
    assert.equal(relay.prediction,wins?y:k)
  }
  return {direct:classify(a),same,relay,unique,
    withdraw:classify(b,dropped,true),directWithdraw:classify(a,dropped,true)}
}
