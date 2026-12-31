import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {CertifiedWeightedReview,prepareDelayedAdmission} from '../../../dist/client.js'

const file=p=>new URL(p,import.meta.url)
const text=p=>readFileSync(file(p),'utf8').replaceAll('\r\n','\n')
const sha=s=>createHash('sha256').update(s).digest('hex')
const id=v=>'sha256:'+sha(JSON.stringify(v))
const lock=JSON.parse(text('inputs.json'))
for (const [p,h] of Object.entries(lock.files)) assert.equal(sha(text(p)),h,p)
const totals=[0,0,0,0]
for (const {sizes} of Object.values(lock.tasks)) {
  const sum=arr=>arr.reduce((a,b)=>a+b,0)
  totals[0]+=sum(sizes.fit)
  totals[1]+=sum(sizes.gate)
  totals[2]+=sum(sizes.stream.filter((_,j)=>j%5===0))
  totals[3]+=sum(sizes.stream.filter((_,j)=>j%5!==0))
}
assert.deepEqual(totals,[398,288,280,1081])
if (process.argv[2]==='--verify') {
  console.log('Verified frozen feedback experiment, partition and probe budget')
  process.exit(0)
}

const data=JSON.parse(text('panels.json'))
const slots=[0,1,2,3,4]
const output=['task,tick,item,receiver,arm,answer,path']
const ticks=['task,tick,size,probe,delivery,fixed,current,counts']
const probes=['task,tick,item,receiver,answer,path']
const models={}
for (const [task,{options,sizes}] of Object.entries(lock.tasks)) {
  const partitions=data[task]
  for (const s of Object.keys(sizes)) assert.deepEqual(partitions[s].map(g=>g.length),sizes[s])
  const {fit,gate,stream}=partitions
  const scope=id([task,lock,fit,gate])
  const roster=slots.map(i=>{
    const rows=fit.flat().filter(([v])=>v[i]>=0)
    const good=rows.filter(([v,y])=>v[i]===y).length
    const w=rows.length===0?0:Math.round(1e6*Math.max(0,Math.log((options-1)*(good+1)/(rows.length-good+1))))
    return {origin:id(lock.models[i]),weights:[0,w]}
  })
  const hits=slots.map(i=>fit.concat(gate).flat().filter(([v,y])=>v[i]===y).length)
  const order=slots.slice().sort((a,b)=>hits[b]-hits[a]||a-b)
  models[task]={weights:roster.map(r=>r.weights[1]),hits,order}

  function weighted(pin,v,i) {
    assert.ok(v[i]>=0)
    const run=new CertifiedWeightedReview({scope:pin,roster,options:options+1,receiver:i,
      localTier:1,margin:405465,fullAudit:false,limit:4,order:'max_weight'})
    const known=new Map([[i,v[i]]])
    let step=run.step(pin)
    while (step.kind==='read') {
      const slot=step.slot
      assert.ok(!known.has(slot))
      const value=v[slot]
      const sameAs=[...known].find(([,x])=>x===value)?.[0]??null
      known.set(slot,value)
      step=run.step(pin,{scope:pin,slot,sameAs,tier:value>=0?1:0})
    }
    assert.equal(step.kind,'decided')
    return [known.get(step.reference),[...known.keys()].slice(1).join('')]
  }
  const key=(stage,j)=>id([scope,stage,j])
  function shadow(stage,j,group) {
    const cluster=key(stage,j)
    const records=[]
    group.forEach(([v],t)=>{
      for (const i of slots) {
        if (v[i]<0) continue
        const [answer,path]=weighted(id([cluster,t,i]),v,i)
        records.push({i,t,own:v[i],answer,reads:path.length})
        if (stage==='stream') probes.push([task,j,t,i,answer,path].join(','))
      }
    })
    // Score only a due cohort. Pending records are never passed to the policy.
    return ()=>{
      const receivers=slots.map(()=>({valid:0,gains:0,losses:0,changed:0,reads:0}))
      for (const {i,t,own,answer,reads} of records) {
        const y=group[t][1],r=receivers[i]
        r.valid++
        r.reads+=reads
        r.gains+=Number(own!==y && answer===y)
        r.losses+=Number(own===y && answer!==y)
        r.changed+=Number(own!==answer)
      }
      return {scope,cluster,size:group.length,receivers}
    }
  }
  const schedule=stream.map((g,j)=>({cluster:key('stream',j),size:g.length,probe:j%5===0}))
  const delay=4
  const engine=prepareDelayedAdmission({scope,delay,
    probeItemLimit:sizes.stream.reduce((a,b,i)=>a+(i%5===0?b:0),0),
    fit:fit.map((_,j)=>key('fit',j)),
    prior:gate.map((g,j)=>shadow('gate',j,g)()),schedule})
  const queue=new Map()
  const bits=table=>table.map(r=>Number(r.enabled)).join('')
  for (const [tick,block] of stream.entries()) {
    const {cluster}=schedule[tick]
    const receipt=queue.get(tick)?.()??null
    queue.delete(tick)
    const {probe,current}=engine.next(scope,{scope,tick,cluster,receipt})
    ticks.push([task,tick,block.length,Number(probe),receipt?tick-delay:'',
      bits(engine.initial),bits(current),current.map(r=>r.n).join('|')].join(','))
    if (probe) {
      queue.set(tick+delay,shadow('stream',tick,block))
      continue
    }
    block.forEach(([v],t)=>{
      for (const i of slots) {
        const own=v[i],local=[own,'']
        const take=j=>j===i?local:[v[j]>=0?v[j]:own,String(j)]
        const invalid=own>=0?local:take(order.find(j=>j!==i))
        const w=own>=0?weighted(id([cluster,t,i]),v,i):invalid
        const fixed=engine.initial[i].enabled?w:invalid
        const adaptive=current[i].enabled?w:invalid
        const policies={L:local,S:take(order[0]),I:invalid,W:w,F:fixed,E:fixed,A:adaptive}
        for (const [arm,[answer,path]] of Object.entries(policies))
          output.push([task,tick,t,i,arm,answer,path].join(','))
      }
    })
  }
  engine.retire()
}
assert.equal(output.length,1+7*5*1081)
for (const [name,content] of [['models.json',JSON.stringify(models,null,2)+'\n'],
  ['decisions.csv',output.join('\n')+'\n'],['ticks.csv',ticks.join('\n')+'\n'],
  ['probes.csv',probes.join('\n')+'\n']]) {
  if (process.argv[2]==='--write') writeFileSync(file(name),content,{flag:'wx'})
  else {
    assert.equal(process.argv[2],'--check')
    assert.equal(text(name),content)
  }
}
console.log('Verified all decisions, probes and admission clocks.')
