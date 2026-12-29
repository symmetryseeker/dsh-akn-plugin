// Direct local replication from public prepared arrays. No AEN packets or test labels.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
const meta=JSON.parse(readFileSync(new URL('inputs.json',import.meta.url)))
function prepared(k){
  const raw=readFileSync('.work/study58/'+k)
  assert.equal(createHash('sha256').update(raw).digest('hex'),meta.hashes[k])
  return raw
}
function get(k){
  return JSON.parse(gunzipSync(readFileSync(new URL(k+'.gz',import.meta.url))))
}
const labels=JSON.parse(prepared('classes.json')),routes=get('decisions'),answers=get('pred')
const list=(n,f)=>Array.from({length:n},(_,j)=>f(j))
function pixels(raw){
  return list(3720,i=>{
    const z=raw.subarray(i*576,(i+1)*576)
    const small=new Uint8Array(144)
    for(let j=0;j<576;j++)small[12*Math.floor(j/48)+Math.floor((j%24)/2)]+=z[j]
    return [z,small]
  })
}
function distances(q,x){
  let l1=0,l2=0
  for(let j=0;j<q.length;j++){
    const d=q[j]-x[j]
    l1+=Math.abs(d)
    l2+=d*d
  }
  return [l2,l1]
}
const train=pixels(prepared('train.u8')),queries=pixels(prepared('queue.u8'))
let checks=0
for(let i=0;i<30;i++){
  assert.equal(new Set(labels[i]).size,62)
  for(let b=0;b<124;b++){
    const q=queries[i*124+b]
    const cost=list(124,j=>{
      const x=train[i*124+j]
      return distances(q[0],x[0]).concat(distances(q[1],x[1]))
    })
    for(let r=0;r<2;r++)for(let a=0;a<4;a++){
      const route=routes[i][4*r+a],out=answers[i][4*r+a]
      const win=ids=>ids.reduce((best,j)=>cost[best][a]<=cost[j][a]?best:j)
      const local=list(31,j=>r*62+j)
      const p=win(local)
      assert.equal(cost[p][a],route.d[b])
      assert.equal(labels[i][p%62],route.P[b])
      for(const k of ['T','S']){
        const owner=k==='T'?r:1-r
        const idx=win(local.concat(list(31,j=>owner*62+31+j)))
        assert.equal(labels[i][idx%62],out[k][b])
      }
      checks+=3
    }
  }
}
console.log('All first answers and matched full-history decisions agree',checks)
