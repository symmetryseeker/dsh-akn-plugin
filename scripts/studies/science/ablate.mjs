// Exploratory component checks. Do not overwrite predeclared scores or generate new predictions.
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {all,combine,decisions,fit,revisionGate,plurality,validation} from './policy.mjs'
import {datasets, sender} from './design.mjs'
const file=s=>new URL('./evidence/'+s,import.meta.url)
const read=f=>JSON.parse(readFileSync(file(f),'utf8'))
const rows=read('rows.json'), notes=read('notes.json'), plan=fit(rows,notes)
assert.deepEqual(plan,read('lock.json').plan)
const observations=[]
const faults=['split','revoke','duplicate']
for(const ds of datasets){
  const {top,nodes}=plan[ds]
  const dev=rows.filter(x=>x.ds===ds&&x.split==='validation')
  for(const i of all){
    const candidate=notes.find(x=>x.ds===ds&&x.owner===sender(ds,i))
    const own=notes.find(x=>x.ds===ds&&x.owner===i)
    const validationVote=validation(dev,i,r=>plurality(r.self,all,i)).decision==='eligible'
    const recipient=nodes[i]
    const stress=Object.fromEntries(faults.map(f=>[f,revisionGate(candidate,recipient.transfer.decision,f)]))
    assert.ok(!Object.values(stress).some(Boolean))
    for(const r of rows.filter(x=>x.ds===ds&&x.split==='test')){
      const d=decisions(r,i,plan)
      observations.push({ds,i,complete:!!(own.advice&&candidate.advice),
        commonValid:[d.self,d.peer,d.none].every(x=>x!=='-'),hit:Object.fromEntries(Object.entries({
          ...d, agreementOnly:combine(r.self,all,i,top),gateOnly:validationVote?d.vote:d.self,
        }).map(([arm,x])=>[arm,+(x===r.gold)]))})
    }
  }
}
function summary(xs){
  const arms=['none','self','peer','governed','vote','agreementOnly','gateOnly','team','expert']
  return {n:xs.length,...Object.fromEntries(arms.map(k=>[k,xs.reduce((z,r)=>z+r.hit[k],0)]))}
}
const changes=Object.fromEntries(['vote','agreementOnly','gateOnly','team'].map(k=>[k,{
  gains:observations.filter(r=>r.hit[k]&&!r.hit.self).length,
  losses:observations.filter(r=>!r.hit[k]&&r.hit.self).length,
}]))
const out={all:summary(observations),changes,bothNotes:summary(observations.filter(x=>x.complete)),
  allValid:summary(observations.filter(x=>x.commonValid)),
  bothAndValid:summary(observations.filter(x=>x.complete&&x.commonValid)),
  nodes:all.map(i=>summary(observations.filter(x=>x.i===i))),
  adopted:summary(observations.filter(x=>plan[x.ds].nodes[x.i].adopt)),
  adoptedAndValid:summary(observations.filter(x=>plan[x.ds].nodes[x.i].adopt&&x.commonValid)),
  rejected:summary(observations.filter(x=>!plan[x.ds].nodes[x.i].adopt))}
if(process.argv.includes('--write'))writeFileSync(file('ablation.json'),JSON.stringify(out,null,2)+'\n')
else assert.deepEqual(out,read('ablation.json'))
console.log('Verified component and sensitivity checks',out.all.n)
