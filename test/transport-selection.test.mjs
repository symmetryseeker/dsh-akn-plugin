import assert from 'node:assert/strict'
import {test} from 'node:test'
import {selectReviewTransport,encodeReviewFragment} from '../dist/client.js'

const key=i=>'sha256:'+String(i).padStart(64,'0')
const active=()=>key(1)
const make=(extra={})=>({scope:active(),profile:key(2),size:3,rows:9,window:3,extraBytes:0,budget:65536,
  calibration:{profile:key(2),exits:{n:2,serialSecond:1,prefixSecond:1,firstDetail:1,secondDetail:1}},...extra})
const choose=x=>selectReviewTransport(make(x),active)

test('expected bytes equal exhaustive iid path averages including overlap and tails',()=>{
  const widths=[0,1,2].map(i=>encodeReviewFragment([0,0,4096],i).length)
  for(let n=1;n<=9;n++) for(const window of [1,2,3,4]) for(const mode of ['serial','pipeline']) {
    const pred=choose({rows:n,window,extraBytes:18})[mode]
    const all=[]
    for(let mask=0;mask<2**n;mask++) {
      const frames=new Set(),groups=new Set()
      let total=0
      for(let i=0;i<n;i++) {
        const b=Math.floor(i/window)
        const steps=mask&(1<<i)?mode==='serial'?2:4:1
        for(let k=0;k<steps;k++) {
          total+=widths[mode==='serial'?0:k<2?1:2]
          const group=b*4+k
          if(!groups.has(group)) total+=3+Math.ceil(Math.min(window,n-b*window)/8)
          groups.add(group)
          frames.add(2*(b+k)+k%2)
        }
      }
      all.push(total+102*frames.size)
    }
    assert.equal(pred.milliBytes,Math.round(1000*all.reduce((a,b)=>a+b)/all.length))
    assert.equal(pred.minimum,Math.min(...all))
    assert.equal(pred.maximum,Math.max(...all))
  }
})
test('budgeting uses bounds rather than predicted traffic, including refusal at one byte short',()=>{
  const large=choose({size:20,rows:64,window:64,calibration:{profile:key(2),exits:{
    n:100,serialSecond:20,prefixSecond:20,firstDetail:0,secondDetail:0}}})
  assert.equal(large.mode,'pipeline')
  assert.equal(choose({rows:1}).mode,'serial')
  const p=choose({})
  assert.equal(choose({budget:Math.min(p.serial.maximum,p.pipeline.maximum)-1}).mode,'defer')
  const only=choose({budget:p.serial.maximum})
  assert.equal(only.mode,'serial')
  assert.equal(only.reserved,p.serial.maximum)
  assert.equal(only.reason,'only_feasible')
})
test('mismatched profile, impossible calibration or revoked session is refused',()=>{
  assert.throws(()=>choose({profile:key(9)}))
  assert.throws(()=>choose({calibration:{profile:key(2),exits:{
    n:12,serialSecond:2,prefixSecond:1,firstDetail:0,secondDetail:0}}}))
  let live=true
  assert.throws(()=>selectReviewTransport(make(),()=>{if(live){live=false;return key(1)}return null}))
})
