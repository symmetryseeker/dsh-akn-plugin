import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assessBatchSeparation as assess } from '../packages/evaluation/src/batch-separation.ts'

function config(caps, marginBps=0, lower=2000000, upper=lower) {
  const roster=caps.map((_,i)=>String(i))
  return { roster, batchSize:4, marginBps, criticalMicros:{lower,upper},
    capacities:caps.map((possibleGains,i)=>({id:roster[i],possibleGains})) }
}

test('integer envelope agrees with exhaustive signed outcomes including holds and losses',()=>{
  let designs=0, assignments=0
  // Include losses even at cap zero. For positive sums they cannot help.
  function visit(caps,n) {
    if(caps.length<n) {
      for(let k=0;k<=3;k++) visit([...caps,k],n)
      return
    }
    const minima=new Map()
    function outcomes(i,sum,squares) {
      if(i===n) {
        assignments++
        if(sum>0 && squares*n>sum**2)
          minima.set(sum,Math.min(minima.get(sum)??Infinity,squares))
        return
      }
      for(let v=-4;v<=caps[i];v++) outcomes(i+1,sum+v,squares+v*v)
    }
    outcomes(0,0,0)
    for (const margin of [0,500,2500,5000,7400]) {
      designs++
      const result=assess(config(caps,margin))
      let best=null, first=null
      for(const [s,q] of minima) {
        if(10000*s<=4*n*margin) continue
        const num=(n-1)*(10000*s-4*n*margin)**2,den=(n*q-s*s)*1e8
        if(!best||BigInt(num)*BigInt(best.den)>BigInt(best.num)*BigInt(den)||
          (BigInt(num)*BigInt(best.den)===BigInt(best.num)*BigInt(den)&&s<best.sum))
          best={num,den,sum:s,squares:q}
        if(num>4*den) first=Math.min(first??Infinity,s)
      }
      assert.equal(result.firstAboveLower,first)
      assert.equal(result.firstAboveUpper,first)
      assert.equal(result.peak?.sum,best?.sum)
      if(best) {
        assert.equal(result.peak.numerator,String(best.num))
        assert.equal(result.peak.denominator,String(best.den))
        assert.equal(result.peak.squares,String(best.squares))
      }
    }
  }
  for(let n=2;n<=4;n++) visit([],n)
  assert.equal(designs,1680)
  assert.equal(assignments,26**2+26**3+26**4)
})

test('exact inequality handles threshold ties, uncertain boundaries and degenerate variance',()=>{
  assert.equal(assess(config([0,0])).status,'mean-blocked')
  assert.equal(assess(config([1,1],2000)).status,'zero-variance')
  assert.equal(assess(config([1,0],0,1000000)).status,'test-blocked')
  assert.equal(assess(config([1,0],0,999999,1000001)).status,'critical-boundary')
  assert.equal(assess(config([1,0],0,999999)).status,'open')
  assert.equal(assess(config([1,2],3750)).status,'mean-blocked')
  const concentrated=assess(config([4,0,0,0,0,0],0,1500000))
  const distributed=assess(config([1,1,1,1,0,0],0,1500000))
  assert.equal(concentrated.gainCap,distributed.gainCap)
  assert.equal(concentrated.status,'test-blocked')
  assert.equal(distributed.status,'open')
})

test('a broken roster, target leakage, invalid budget and unsafe arithmetic all fail closed',()=>{
  const r=config([0,2])
  for(const change of [{roster:['1','0']},{roster:['0','0']},{capacities:r.capacities.slice(1)},
    {batchSize:1},{batchSize:Number.MAX_SAFE_INTEGER},{marginBps:0.1},{outcome:1},
    {criticalMicros:{lower:2,upper:1}},{capacities:r.capacities.map(x=>({...x,truth:0}))}])
    assert.throws(()=>assess({...r,...change}))
  assert.throws(()=>assess({...config([10000001,0]),batchSize:10000001}))
})
