import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {CertifiedWeightedReview,prepareReceiverAdmission} from '../../../dist/client.js'

const file=p=>new URL(p,import.meta.url)
const text=p=>readFileSync(file(p),'utf8').replaceAll('\r\n','\n')
const sha=s=>createHash('sha256').update(s).digest('hex')
const id=v=>'sha256:'+sha(JSON.stringify(v))
const lock=JSON.parse(text('inputs.json'))
for (const [path,h] of Object.entries(lock.files)) assert.equal(sha(text(path)),h,path)
for (const [s,n,total] of [['fit',191,196],['gate',184,190],['test',590,614]]) {
  const counts=lock.splits[s].sizes
  assert.equal(counts.length,n)
  assert.equal(counts.reduce((a,b)=>a+b,0),total)
}
if (process.argv[2]==='--verify') {
  console.log('HELM Lite registration verified')
  process.exit(0)
}
const data=JSON.parse(text('panels.json'))
for (const s of Object.keys(lock.splits)) assert.deepEqual(data[s].map(x=>x.length),lock.splits[s].sizes)
const fit=data.fit.flat()
const training=fit.concat(data.gate.flat())
const hits=(rows,i)=>rows.filter(([answers,gold])=>answers[i]===gold).length
const correct=lock.models.map((_,i)=>hits(training,i))
const anchor=correct.indexOf(Math.max(...correct))
const roster=lock.models.map((m,i)=>{
  const good=hits(fit,i)
  return {origin:id(m),weight:Math.round(1e6*Math.max(0,Math.log(3*(good+1)/(fit.length-good+1))))}
})
const generation=id([lock,roster,data.fit,data.gate])
const cluster=(s,g)=>id([generation,s,g])
const scoped=(s,g,t,i)=>id([generation,s,g,t,i])
const standard=(scope,receiver,valid)=>new CertifiedWeightedReview({
  scope,receiver,localTier:valid?1:0,options:5,margin:405465,limit:4,fullAudit:false,order:'max_weight',
  roster:roster.map(r=>({origin:r.origin,weights:[0,r.weight]})),
})

// The caller supplies only local validity. Sequential replies compare against
// previously read slots, never a global vote ID or current grade.
function replay(run,scope,receiver,answers) {
  const known=new Map([[receiver,answers[receiver]]])
  let step=run.step(scope)
  while (step.kind==='read') {
    const slot=step.slot
    assert.ok(!known.has(slot))
    const vote=answers[slot]
    const sameAs=[...known].find(([,value])=>value===vote)?.[0]??null
    known.set(slot,vote)
    step=run.step(scope,{scope,slot,tier:vote<0?0:1,sameAs})
  }
  assert.equal(step.kind,'decided')
  assert.ok(known.has(step.reference))
  return [known.get(step.reference),[...known.keys()].slice(1).join('')]
}
const validation=[]
for (const [g,group] of data.gate.entries()) {
  for (const [t,[votes,gold]] of group.entries()) {
    votes.forEach((own,i)=>{
      const scope=scoped('gate',g,t,i)
      const [answer,path]=replay(standard(scope,i,own>=0),scope,i,votes)
      validation.push({generation,cluster:cluster('gate',g),item:id([generation,'gate',g,t]),receiver:i,
        before:own===gold,after:answer===gold,changed:own!==answer,reads:path.length})
    })
  }
}
const policy=prepareReceiverAdmission({generation,roster,validation,
  fitClusters:data.fit.map((_,g)=>cluster('fit',g))})
const audit={anchor,correct,weights:roster.map(r=>r.weight),
  validation:policy.evidence.map(x=>[x.n,...[x.mean,x.se,x.lower].map(n=>Math.round(n*1e6)),x.admit])}
const lines=['group,item,receiver,arm,answer,path']
for (const [g,block] of data.test.entries()) {
  for (const [t,[votes]] of block.entries()) {
    votes.forEach((own,i)=>{
      const scope=scoped('test',g,t,i)
      const local=[own,'']
      const single=i===anchor?local:[votes[anchor]<0?own:votes[anchor],String(anchor)]
      const size=v=>v<0?0:votes.filter(x=>x===v).length
      const max=Math.max(...votes.map(size))
      const plurality=[size(own)===max?own:votes.find(x=>size(x)===max),
        votes.map((_,j)=>j===i?'':String(j)).join('')]
      const weighted=replay(standard(scope,i,own>=0),scope,i,votes)
      const run=policy.start({generation,scope,receiver:i,valid:own>=0,cluster:cluster('test',g)})
      const admitted=replay(run,scope,i,votes)
      assert.deepEqual(admitted,run.enabled?weighted:local)
      const arms={L:local,S:single,V:plurality,W:weighted,P:i===anchor?local:weighted,A:admitted}
      for (const [arm,[answer,path]] of Object.entries(arms))
        lines.push([g,t,i,arm,answer,path].join(','))
    })
  }
}
policy.retire()
assert.equal(lines.length,1+614*5*6)
for (const [path,content] of [['decisions.csv',lines.join('\n')+'\n'],
  ['calibration.json',JSON.stringify(audit,null,2)+'\n']]) {
  if (process.argv[2]==='--write') writeFileSync(file(path),content,{flag:'wx'})
  else {
    assert.equal(process.argv[2],'--check')
    assert.equal(text(path),content)
  }
}
console.log('Replayed six policies at all 3,070 held-out positions.')
