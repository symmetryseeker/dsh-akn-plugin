import assert from 'node:assert/strict'
import { datasets, hosts, sender } from './design.mjs'
import { assessTransferUtility } from '../../../packages/client/src/utility.ts'
import { checkRevision, RevisionBudget } from '../../../packages/client/src/governance.ts'

export const all=[0,1,2,3]
export const noSol=[0,1,2]
export function plurality(answers,ids,receiver) {
  const counts = [...'ABCD'].map(s => [s,ids.filter(i=>answers[i]===s).length]).sort((a,b)=>b[1]-a[1])
  return counts[0][1]>=2 && counts[0][1]>counts[1][1] ? counts[0][0] : answers[receiver]
}

export function combine(answers,ids,i,top) {
  const voted=plurality(answers,ids,i)
  return voted===answers[top] ? voted : answers[i]
}
export function validation(rows,i,candidate) {
  assert.equal(rows.length,48)
  const blocks=Array.from({length:6},(_,b)=>{
    let corrected=0,regressed=0
    for(const r of rows.slice(8*b,8*b+8)) {
      assert.equal(r.split,'validation')
      const base=r.self[i]===r.gold, alt=candidate(r)===r.gold
      corrected+=Number(!base&&alt)
      regressed+=Number(base&&!alt)
    }
    return {blockId:String(b),corrected,regressed,extraCost:0,hardFailure:false}
  })
  return assessTransferUtility(blocks,{correction:1,regression:1})
}
// This study allows a single authenticated store readback only for H0 shadow
// suggestions. It does not constitute independent factual confirmation.
export function revisionGate(packet,decision,mutation='none') {
  if(!packet?.advice)return false
  const view={scope:packet.ds,subject:packet.experienceId,revision:packet.revision,
    digest:packet.digest,content:packet.advice}
  const receipt={...view,witness:'isolated-store',upstream:packet.id,withdrawn:mutation==='revoke',validUntil:2}
  if(mutation==='split')view.content+=' changed'
  const verdict=checkRevision(view,mutation==='duplicate'?[receipt,receipt]:[receipt],1,mutation==='duplicate'?2:1)
  const ledger=new RevisionBudget(1)
  ledger.register(view.subject)
  ledger.review(view.subject,verdict,decision)
  return ledger.reserve('shadow-check',view.subject,1)
}
export function fit(rows,packets) {
  const plan={}
  for(const ds of datasets) {
    const dev=rows.filter(r=>r.ds===ds&&r.split==='validation')
    const scores=all.map(i=>dev.filter(r=>r.self[i]===r.gold).length)
    const best=ids=>ids.slice().sort((i,j)=>scores[j]-scores[i]||i-j)[0]
    const top=best(all),top3=best(noSol)
    const nodes=hosts.map((_,i)=>{
      const source=sender(ds,i)
      const packet=packets.find(p=>p.ds===ds&&p.owner===source)
      const transfer=validation(dev,i,r=>r.peer[i])
      const adopt=revisionGate(packet,transfer.decision)
      const cooperative=validation(dev,i,r=>combine(r.self,all,i,top))
      const three=i<3?validation(dev,i,r=>combine(r.self,noSol,i,top3)):null
      return {source,transfer,adopt,cooperative,three}
    })
    plan[ds]={scores,top,top3,nodes}
  }
  return plan
}
export function decisions(r,i,plan) {
  const {top,top3,nodes}=plan[r.ds]
  const node=nodes[i],a=r.self
  return {none:r.none[i],self:a[i],peer:r.peer[i],governed:node.adopt?r.peer[i]:a[i],
    vote:plurality(a,all,i),expert:a[top],
    team:node.cooperative.decision==='eligible'?combine(a,all,i,top):a[i],
    ...(i<3?{vote3:plurality(a,noSol,i),team3:node.three.decision==='eligible'?combine(a,noSol,i,top3):a[i]}:{})}
}
