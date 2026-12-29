// Independently recompute all route assignments before opening any test outcomes.
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const read=name=>readFileSync(new URL(name,import.meta.url))
const lock=JSON.parse(read('lock.json'))
const hash=data=>createHash('sha256').update(data).digest('hex')
const get=name=>{
  const data=gunzipSync(read(name+'.gz'))
  assert.equal(hash(data),lock[name])
  return data
}
const cal=get('cal'),routes=get('routes'),pred=get('pred')
assert.equal(cal.length,500*32*4)
assert.equal(routes.length,1500)
const gain=(p,y,z)=>p===z?0:(z===y?990:p===y?-1510:-10)
for(let i=0;i<100;i++) {
  const margins=[]
  for(let j=0;j<5;j++) {
    let d=0
    const id=i*5+j
    for(let t=0;t<32;t++) {
      const k=(id*32+t)*4
      const [p,a,b,y]=cal.subarray(k,k+4)
      assert.ok(Math.max(p,a,b,y)<62)
      d+=gain(p,y,b)-gain(p,y,a)-1
      if(t===7) assert.equal(routes[id*3+2],Number(d>0))
    }
    assert.equal(routes[id*3],Number(d>0))
    margins.push(d)
  }
  const f=Number(margins.reduce((a,b)=>a+b)>0)
  for(let j=0;j<5;j++) assert.equal(routes[i*15+j*3+1],f)
}
console.log('Rebuilt all 1500 choices from 16000 calibration positions.')
if(!process.argv.includes('--blind')) score()

function score() {
  const spec=JSON.parse(read('inputs.json'))
  const gold=gunzipSync(read('labels.gz'))
  assert.equal(hash(gold),spec.labelsSHA256)
  const out=JSON.parse(read('results.json'))
  const sum=v=>v.reduce((a,b)=>a+b,0), avg=v=>sum(v)/v.length
  const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' vs '+b)
  const offsets=[0]
  for(const n of spec.counts) offsets.push(offsets.at(-1)+n)
  assert.equal(offsets.at(-1),gold.length)
  const all=[]
  let pos=0
  for(let i=0;i<100;i++) {
    for(let j=0;j<5;j++) {
      const w=j===0?i:100+4*Math.floor(i/4)+j-1
      const ix=15*i+3*j, n=spec.counts[w]
      const ids=[0,1,2,...routes.subarray(ix,ix+3).map(x=>x+1)]
      const v={i,j}
      for(const [k,arm] of Array.from('PTSAFD').entries()) {
        const idx=ids[k]
        let u=0,ok=0,fix=0,loss=0,change=0
        for(let t=0;t<n;t++) {
          const y=gold[offsets[w]+t],p=pred[pos+t*3],z=pred[pos+t*3+idx]
          ok+=Number(y===z)
          change+=Number(z!==p)
          fix+=Number(y===z && y!==p)
          loss+=Number(y===p && y!==z)
          u+=gain(p,y,z)-Number(idx===2)
        }
        v[arm+'V']=u/n
        v[arm+'accuracy']=100*ok/n
        v[arm+'changes']=1000*change/n
        v[arm+'gains']=1000*fix/n
        v[arm+'losses']=1000*loss/n
        v[arm+'peerPct']=idx===2?100:0
      }
      all.push(v)
      pos+=3*n
    }
  }
  assert.equal(pos,pred.length)
  function check(arr,ref) {
    for(const key of Object.keys(ref)) {
      if(key==='HV') {
        const ids=[...new Set(arr.map(v=>v.i))]
        near(avg(ids.map(i=>Math.max(...['TV','SV'].map(k=>avg(arr.filter(v=>v.i===i).map(v=>v[k])))))),ref[key])
      } else near(avg(arr.map(v=>v[key])),ref[key])
    }
  }
  check(all,out.overall)
  check(all.filter(v=>v.j),out.new)
  check(all.filter(v=>!v.j),out.home)
  out.algorithms.forEach((ref,i)=>check(all.filter(v=>v.i%4===i),ref))
  const pools=out.pools.map((ref,k)=>{
    const rows=all.slice(k*20,k*20+20)
    check(rows,ref)
    return rows
  })
  let dist=[1]
  for(let i=0;i<25;i++) dist=Array.from({length:i+2},(_,k)=>((dist[k-1]||0)+(dist[k]||0))/2)
  const ps={}
  for(const k of 'FTSD') {
    const x=pools.map(a=>avg(a.map(v=>v.AV-v[k+'V'])))
    const r=out.tests[k],n=x.filter(t=>t>10+1e-8).length
    assert.equal(n,r.above10)
    assert.equal(r.positive,x.filter(t=>t>1e-8).length)
    near(avg(x),r.mean)
    const left=x.map((v,i)=>avg(x.filter((u,j)=>i!==j)))
    near(Math.min(...left),r.deletion[0])
    near(Math.max(...left),r.deletion[1])
    ps[k]=sum(dist.slice(n))
    near(ps[k],r.p)
  }
  let prev=0
  const order=[...'TSD'].sort((x,y)=>ps[x]-ps[y])
  for(const [i,k] of order.entries()) {
    prev=Math.max(prev,Math.min(1,ps[k]*(3-i)))
    near(prev,out.tests[k].holm)
    ps[k]=prev
  }
  for(const [k,v] of Object.entries(out.tests)) assert.equal(v.pass,ps[k]<0.05&&v.mean>10&&v.deletion[0]>0)
  console.log('Verified all positions, pool, receiver and source averages, fixed policy ceiling and paired tests.')
}
