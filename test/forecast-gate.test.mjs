import {test} from 'node:test'
import assert from 'node:assert/strict'
import {
  correctionDigest, forecastDiameter, forecastPlanDigest, forecastEvidenceDigest,
  forecastQueryDigest, prepareForecastGate,
} from '../dist/client.js'

const tag=n=>'sha256:'+n.toString(16).padStart(64,'0')
const forecasts=(x=101,y=99)=>[[x],[y],[x],[x],[y]].map(row=>row.map(String))
const features=[0,0,0,0,0,0]

function sample(n=32,gain=2_000_000,cost=0){
  const plan={context:tag(1),mode:'diverse',cap:5_000_000,margin:100_000,costCap:2_000_000,
    startsAt:10,expiresAt:100,alphaMicros:50_000,familySize:2,
    fit:[tag(2)],calibration:Array.from({length:n},(_,i)=>tag(i+50))}
  const evidence={planDigest:forecastPlanDigest(plan),blocks:plan.calibration.map(cluster=>({
    cluster,observedAt:9,members:Array.from({length:8},(_,receiver)=>({
      receiver,diameter:2_000_000,privateLoss:3_000_000,policyLoss:3_000_000-gain,extraCost:cost,
    })),
  }))}
  const query={context:plan.context,cluster:tag(3),scope:tag(4),receiver:0,features,predictions:forecasts()}
  return {plan,evidence,query}
}

function setup({plan,evidence,query}=sample()){
  const gate=prepareForecastGate(plan,evidence)
  const seal={planDigest:forecastPlanDigest(plan),evidenceDigest:forecastEvidenceDigest(evidence),
    queryDigest:forecastQueryDigest(query),now:12,generation:1,peerEnabled:true}
  const values=new Map(),opened=[],reads=[]
  const entries=Array.from({length:32},(_,i)=>{
    const info={scope:query.scope,source:i>>2,cut:i%4,features:[i,...features.slice(1)]}
    const gain=info.source===0?[500_000,0,0,0]:[0,500_000,0,0]
    const id=correctionDigest(info,gain)
    values.set(id,gain)
    return {...info,id}
  })
  const listed=new Set(values.keys())
  const access={scope:query.scope,receiver:query.receiver,listed,readable:listed,withdrawn:new Set()}
  function open(mode){
    opened.push(mode)
    return mode==='private'?entries.slice(0,4):entries
  }
  function run(hook=()=>{}){
    return gate.decide(query,()=>seal,open,()=>access,id=>{
      reads.push(id)
      hook(reads.length,seal,access)
      return values.get(id)
    })
  }
  return {run,seal,gate,opened,reads,access,query,entries}
}

test('diameter uses whole vectors, exact ceilings and a shared integer scale',()=>{
  assert.equal(forecastDiameter(forecasts(0,0)),0)
  assert.equal(forecastDiameter(forecasts(0,3)),200_000_000)
  assert.equal(forecastDiameter(forecasts(-2,3)),200_000_000)
  assert.equal(forecastDiameter(forecasts(-2,-1)),66_666_667)
  assert.equal(forecastDiameter(forecasts(10n**60n+1n,10n**60n)),1)
  // Per-time maxima from incompatible pairs would overstate the diameter.
  const x=[[1,1,1],[-1,1,1],[1,-1,1],[1,1,-1],[1,1,1]].map(row=>row.map(String))
  assert.equal(forecastDiameter(x),133_333_334)
  for(const bad of ['+1','01','1e8','0.5','-0','9'.repeat(65)])
    assert.throws(()=>forecastDiameter(forecasts(bad,0)))
  assert.throws(()=>forecastDiameter([['1','2'],...forecasts().slice(1)]))
})

test('exhaustive signed scalar grid bounds every rounded swap and both extremal labels',()=>{
  const grid=Array.from({length:21},(_,i)=>i-10)
  const loss=(x,y)=>x===y?0:Math.round(200_000_000*Math.abs(x-y)/(Math.abs(x)+Math.abs(y)))
  for(const a of grid) for(const b of grid){
    const bound=forecastDiameter(forecasts(a,b))
    const changes=grid.map(y=>loss(a,y)-loss(b,y))
    assert.ok(Math.min(...changes)>=-bound && Math.max(...changes)<=bound)
    assert.equal(Math.max(...changes),loss(a,b))
    assert.equal(Math.min(...changes),0-loss(a,b))
  }
})

test('a sealed independent ledger opens one route and only four correction records',()=>{
  const s=setup()
  assert.equal(s.gate.summary.admitted,true)
  const decision=s.run()
  assert.equal(decision.reason,'admitted')
  assert.equal(decision.action,2)
  assert.deepEqual(decision.slots,[0,4,8,12])
  assert.deepEqual(s.opened,['diverse'])
  assert.deepEqual(s.reads,decision.receipts)
  const x=sample()
  x.plan.mode='nearest'
  x.evidence.planDigest=forecastPlanDigest(x.plan)
  const pooled=setup(x)
  assert.deepEqual(pooled.run().slots,[0,1,2,3])
  assert.deepEqual(pooled.opened,['nearest'])
})

test('strict opportunity, inclusive risk cap and no hidden peer reads',()=>{
  for(const [a,b,reason] of [[2001,1999,'low-upside'],[1,1,'low-upside'],
                             [41,39,'admitted'],[40,38,'over-limit']]){
    const x=sample()
    x.query.predictions=forecasts(a,b)
    const s=setup(x)
    const decision=s.run()
    assert.equal(decision.reason,reason)
    if(reason!=='admitted'){
      assert.deepEqual(s.opened,['private'])
      assert.deepEqual(s.reads,s.entries.slice(0,4).map(e=>e.id))
    }
  }
  const paused=setup()
  paused.seal.peerEnabled=false
  assert.equal(paused.run().reason,'disabled')
  assert.deepEqual(paused.opened,['private'])
})

test('empty, weak, costly, negative and multiplicity-corrected histories keep the private route',()=>{
  const wide=sample()
  wide.plan.familySize=10_000
  wide.evidence.planDigest=forecastPlanDigest(wide.plan)
  for(const s of [sample(0),sample(1),sample(32,2_000_000,2_000_000),sample(32,-1_000_000),wide]){
    const f=setup(s)
    assert.equal(f.gate.summary.admitted,false)
    const result=f.run()
    assert.equal(result.reason,'uncertified')
    assert.equal(result.action,1)
    assert.deepEqual(f.opened,['private'])
    assert.equal(f.reads.length,4)
  }
})

test('missing blocks, overlap, stale plans and inconsistent private fallback cannot certify',()=>{
  for(const corrupt of [
    x=>x.plan.fit.push(x.plan.calibration[0]),
    x=>x.plan.calibration.push(x.plan.calibration[0]),
    x=>x.plan.context=tag(45),
    x=>x.evidence.blocks.pop(),
    x=>x.evidence.blocks.reverse(),
    x=>x.evidence.blocks[0].observedAt=10,
    x=>x.evidence.blocks[0].members.pop(),
    x=>x.evidence.blocks[0].members[0].receiver=1,
    x=>x.evidence.blocks[0].members[0].diameter=100,
    x=>x.evidence.blocks[0].members[0].diameter=6_000_000,
    x=>x.evidence.blocks[0].members[0].extraCost=2_000_001,
  ]){
    const x=sample(3)
    corrupt(x)
    assert.throws(()=>prepareForecastGate(x.plan,x.evidence))
  }
})

test('query substitutions, stale evidence and held-out leakage are rejected before metadata access',()=>{
  for(const change of [
    s=>s.query.features=[1,0,0,0,0,0],
    s=>s.query.predictions=forecasts(5,5),
    s=>s.seal.evidenceDigest=tag(44),
    s=>s.seal.planDigest=tag(21),
    s=>s.seal.now=100,
    s=>s.seal.now=9,
  ]){
    const s=setup(sample(1))
    change(s)
    assert.equal(s.run(),null)
    assert.deepEqual(s.opened,[])
  }
  for(const id of [tag(2),tag(50)]){
    const x=sample(1)
    x.query.cluster=id
    const s=setup(x)
    assert.equal(s.run(),null)
    assert.equal(s.opened.length,0)
  }
})

test('withdrawal, generation or clock change during access never opens a second route',()=>{
  for(const [stop,edit] of [[1,s=>s.generation++],[2,s=>s.peerEnabled=false],
      [3,s=>s.now--],[4,s=>s.evidenceDigest=tag(42)],[4,s=>s.now=100]]){
    const state=setup()
    assert.equal(state.run((i,s)=>{if(i===stop) edit(s)}),null)
    assert.deepEqual(state.opened,['diverse'])
    assert.equal(state.reads.length,stop)
  }
  const state=setup()
  assert.equal(state.run((i,s,a)=>{if(i===1) a.withdrawn.add(state.entries[4].id)}),null)
  assert.equal(state.reads.length,1)
  assert.deepEqual(state.opened,['diverse'])
})

test('certificate and reported floor agree with exact products on signed synthetic blocks',()=>{
  const runs=[[],[0],[-2,0,2],Array(20).fill(2),Array(55).fill(2),
    Array.from({length:47},(_,k)=>k%8===2?-2:k%4===1?0:2)]
  for(const gains of runs){
    const x=sample(gains.length)
    const den=32n*8n*7_100_000n
    let product=1n
    const terms=[1n,2n,4n,8n,16n,24n].map(bet=>{
      let v=1n
      for(const [k,gain] of gains.entries()){
        const row=x.evidence.blocks[k]
        for(const member of row.members) member.policyLoss=member.privateLoss-gain*1_000_000
        v*=den+bet*8n*BigInt(gain*1_000_000-100_000)
      }
      return v
    })
    for(let i=0;i<gains.length;i++) product*=den
    const top=terms.reduce((a,b)=>a+b,0n)
    const scale=product*6n
    const summary=prepareForecastGate(x.plan,x.evidence).summary
    assert.equal(summary.admitted,top>40n*scale)
    assert.equal(BigInt(summary.wealthFloor),top/scale)
  }
})
