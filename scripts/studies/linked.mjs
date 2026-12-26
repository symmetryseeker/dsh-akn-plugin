// Post-hoc advisory checks only. Never revise the preregistered contrasts.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {assessLinkedTransferUtility} from '../../packages/client/src/utility.ts'
const file=k=>new URL('./'+k,import.meta.url)
const read=k=>readFileSync(file(k),'utf8').replaceAll('\r\n','\n')
function audit(name){
  const path=name+'/evidence/'
  const {primary}=JSON.parse(read(path+'results.json'))
  const [header,...lines]=read(path+'scores.csv').trim().split('\n')
  const keys=header.split(',')
  const groups=new Map()
  for(const line of lines){
    const vals=line.split(',')
    assert.equal(vals.length,keys.length)
    const r=Object.fromEntries(keys.map((k,i)=>[k,vals[i]]))
    const blockId=[name,r.ds??'banking77',r.node,r.b].join('/')
    const group=groups.get(blockId)??{blockId,corrected:0,regressed:0,extraCost:0,hardFailure:false,exposures:[]}
    if(r.network===r.gold&&r.local!==r.gold)group.corrected++
    if(r.network!==r.gold&&r.local===r.gold)group.regressed++
    for(const id of [r.networkID,r.localID])if(id)group.exposures.push(name+'/'+(r.ds??'banking77')+'/'+id)
    groups.set(blockId,group)
  }
  const blocks=[...groups.values()]
  const assess=regression=>assessLinkedTransferUtility(blocks,{correction:1,regression})
  const unit=assess(1)
  assert.equal(unit.components.length,primary.componentCheck.components)
  assert.equal(unit.grouped.net,primary.net)
  assert.equal(unit.components.reduce((n,g)=>n+g.corrected,0),primary.gains)
  assert.equal(unit.components.reduce((n,g)=>n+g.regressed,0),primary.losses)
  const sensitivity=[1,1.5,2].map(regression=>{
    const {decision,ungrouped,grouped}=assess(regression)
    return {regression,decision,ungrouped,grouped}
  })
  console.log(name,blocks.length,'batches,',unit.components.length,'components',sensitivity.map(x=>[x.regression,x.ungrouped.decision,x.decision,x.grouped.net]))
  return {components:unit.components,sensitivity}
}
const result={chronicle:audit('chronicle'),intent:audit('intent')}
if(process.argv.includes('--write'))writeFileSync(file('linked.json'),JSON.stringify(result,null,2)+'\n')
else assert.deepEqual(result,JSON.parse(read('linked.json')))
