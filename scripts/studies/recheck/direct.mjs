// Independent direct-copy reproduction from the split feature matrix and TRAIN labels.
// No access to targets.bin, labels.gz, score tables, or any AEN database.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {gunzipSync} from 'node:zlib'

const read=k=>readFileSync(new URL(k,import.meta.url))
const load=k=>gunzipSync(read(k))
const sha=b=>createHash('sha256').update(b).digest('hex')
const list=(n,f)=>Array.from({length:n},(_,i)=>f(i))
const order=cost=>Array.from(cost.keys()).sort((a,b)=>cost[a]-cost[b] || a-b)
const meta=JSON.parse(read('inputs.json')).meta
const packets=JSON.parse(load('messages.gz'))
const requests=JSON.parse(load('requests.gz'))
const pred=load('pred.gz')
let cursor=0

function dist(x,z,k) {
  let d=0
  for(let j=0;j<x.length;j++) {
    const v=x[j]-z[j]
    d+=k===2?-x[j]*z[j]:k===1?Math.abs(v):v*v
  }
  return d
}

function vote(a,cost,y) {
  const ranked=order(cost).slice(0,[1,5,7,1][a])
  const votes=Array(11).fill(0)
  for(const j of ranked) votes[y[j]]+=a===2?Math.floor(1e12/(10000+cost[j])):1
  const best=Math.max(...votes)
  return y[ranked.find(j=>votes[y[j]]===best)]
}

for(const [name,spec] of Object.entries(meta)) {
  const data=readFileSync('.work/study55/'+name+'.bin')
  const classes=readFileSync('.work/study55/'+name+'.y')
  assert.equal(sha(data),spec.features)
  assert.equal(sha(classes),spec.labels)
  const X=list(64*184,i=>list(spec.cols,j=>data.readInt16LE(2*(spec.cols*i+j))))
  for(let i=0;i<64;i++) {
    const x=X.slice(i*120,i*120+120)
    const y=Array.from(classes.subarray(i*120,i*120+120))
    const seed=x.slice(0,12), local=y.slice(0,12)
    const peerIds=list(54,j=>42+30*Math.floor(j/18)+j%18)
    const labels=peerIds.map(j=>y[j])
    const proposed=peerIds.map((index,j)=>{
      const s=Math.floor(j/18),start=30*(1+s)
      const costs=x.slice(start,start+12).map(v=>dist(x[index],v,s))
      const guess=y[start+order(costs)[0]]
      assert.deepEqual(packets[name][i][s][j%18],[guess,y[index]])
      return guess
    })
    const current=list(36,j=>6+18*Math.floor(j/12)+j%12)
    for(let a=0;a<4;a++) {
      const metric=a===3?1:0
      const checks=current.map(k=>vote(a,seed.map(v=>dist(v,x[peerIds[k]],metric)),local))
      assert.deepEqual(checks,requests[name][i][a].local)
      const plans=requests[name][i][a].requests
      const views=Array(24)
      views[2]=labels
      for(let c=0;c<3;c++) {
        const presented=labels.map((v,k)=>Math.floor(k/18)===c&&k%18>=6?proposed[k]:v)
        views[3+c]=presented
        function consult(indices) {
          const z=presented.slice()
          for(const j of indices) z[current[j]]=labels[current[j]]
          return z
        }
        for(const [arm,start] of [['B',6],['R',9],['D',12]])
          views[start+c]=consult(plans[c][arm])
        for(let h=0;h<3;h++) views[15+3*c+h]=consult(plans[c].H[h])
      }
      for(let j=0;j<64;j++) {
        const query=X[7680+i*64+j]
        const squared=x.map(row=>dist(query,row,0))
        const cost=a===3?x.map(row=>dist(query,row,1)):squared
        const primary=cost.slice(0,12)
        assert.equal(vote(a,primary,local),pred[cursor++])
        const own=order(squared.slice(12,30)).slice(0,6).map(v=>12+v)
        assert.equal(vote(a,primary.concat(own.map(k=>cost[k])),local.concat(own.map(k=>y[k]))),pred[cursor++])
        const nearest=order(peerIds.map(k=>squared[k])).slice(0,6)
        const distances=primary.concat(nearest.map(k=>cost[peerIds[k]]))
        for(let v=2;v<24;v++) {
          const answers=local.concat(nearest.map(k=>views[v][k]))
          assert.equal(vote(a,distances,answers),pred[cursor++])
        }
      }
    }
  }
  console.log('Matched training claims, receiver checks and forecasts for',name)
}
assert.equal(cursor,pred.length)
console.log(cursor,'predictions reproduced')
