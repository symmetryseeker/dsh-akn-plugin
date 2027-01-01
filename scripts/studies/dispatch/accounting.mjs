// Post-score reconciliation only. Replay the registered hindsight ceilings.
import {auditSwitchingOpportunity} from '../../../dist/client.js'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const summary=JSON.parse(readFileSync(new URL('summary.json',import.meta.url),'utf8'))
const id=v=>'sha256:'+createHash('sha256').update(JSON.stringify(v)).digest('hex')
let potential=0,regret=0,net=0
for(const [name,d] of Object.entries(summary.tasks)) {
  const scope=id(name)
  const roster=d.sessions.map((r,i)=>({receiver:id(r.receiver),unit:id([name,i]),context:id(r.rows)}))
  const receipts=d.sessions.map((r,i)=>({scope,unit:roster[i].unit,left:r.serial,right:r.pipeline,
    chosen:r.mode==='serial'?'left':'right'}))
  const result=auditSwitchingOpportunity({scope,kind:'paired-development',roster,receipts})
  // All five sizes differ within each receiver. The context ceiling is thus
  // saturated and should not be presented as evidence of generalization.
  assert.equal(result.constantWithinContext,true)
  assert.equal(result.fixed,d.total.H)
  assert.equal(result.selected,d.total.A)
  assert.equal(result.oracle,d.total.I)
  assert.equal(result.visible,result.potential)
  potential+=result.potential;regret+=result.regret;net+=result.net
}
assert.equal(net,potential-regret)
console.log('Retrospective potential, regret, net bytes',potential,regret,net)
