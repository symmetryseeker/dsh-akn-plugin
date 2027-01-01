import {readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {gzipSync,gunzipSync} from 'node:zlib'
import {historyQueryDigest,prepareHistorySelector,boundedCorrectionDigest,prepareBoundedCorrection,projectForecastCorrection} from '../../../dist/client.js'

const here=fileURLToPath(new URL('.',import.meta.url)), root=process.argv[2]
const read=name=>readFileSync(join(here,name),'utf8').replaceAll('\r\n','\n')
const local=name=>readFileSync(join(root,name),'utf8').replaceAll('\r\n','\n')
const unpack=name=>gunzipSync(readFileSync(join(here,name+'.gz'))).toString()
const hash=x=>createHash('sha256').update(x).digest('hex')
const panels=root?local('panels.json'):unpack('panels.json')
const counts=root?local('counts.json'):read('counts.json')
const freeze=process.argv[3]==='--freeze'
const raw=root?local('plans.ndjson'):null
const plans=raw?.trimEnd().split('\n')
const bounded=[]
const revision='sha256:'+hash(read('policy.json'))
function compact(t,raw){
  if('column' in t)return {column:t.column,threshold:t.threshold,left:compact(t.left,raw),right:compact(t.right,raw)}
  return {id:t.id,original:t.original,route:raw?t.original:t.route}
}
const selectors=[false,true].map(raw=>prepareHistorySelector({
  revision,tree:compact(JSON.parse(read('policy.json')).tree,raw),
}))
let index=0
function allocate([name,token,group]){
  assert.equal(hash('aen105/v1/'+JSON.stringify(group)),token)
  const scope='sha256:'+token
  const records=new Map()
  const headers=group.flatMap((row,source)=>row[5].map(([,anchor,features,gains],cut)=>{
    const meta={scope,source,cut,anchor,features}
    const id=boundedCorrectionDigest(meta,gains)
    records.set(id,gains)
    return {...meta,id}
  }))
  assert.equal(records.size,32)
  const select=prepareBoundedCorrection([...headers,...headers].reverse())
  const listed=new Set(records.keys())
  return group.map(([key,length,anchor,features,totals],receiver)=>{
    const grants={scope,receiver,listed,readable:listed,withdrawn:new Set()}
    assert.equal(key[0],name[0])
    if(plans){
      const [task,scale,matrix]=JSON.parse(plans[index].replace(/(?<=[,\[])-?\d+(?=[,\]])/g,'"$&"'))
      assert.equal(task,key)
      const out=matrix.map((_,proposal)=>{
        const {numerators,clamped,changed}=projectForecastCorrection(matrix,anchor,proposal)
        return [numerators,clamped,changed]
      })
      bounded.push(JSON.stringify([key,String(BigInt(scale)*1599n),out]))
    }
    index++
    const query={scope,receiver,length,features,totals,frequency:['Yearly','Quarterly','Monthly'].indexOf(name),
      headers:[...headers,...headers].reverse()}
    const queryDigest=historyQueryDigest(query)
    const routed=selectors.map(engine=>{
      const auth={...grants,policyDigest:engine.policyDigest,queryDigest,generation:1}
      const reads=[]
      const result=engine.choose(query,()=>auth,id=>{reads.push(id);return records.get(id)})
      assert.equal(result.anchor,anchor)
      assert.deepEqual(result.receipts,reads)
      assert.equal(reads.length,4)
      return [result.leaf,result.route,[result.proposal,Number(result.aboveMargin),...result.slots]]
    })
    const fixed=['matched','private','nearest','fixed'].map(mode=>{
      const reads=[]
      const result=select({scope,receiver,anchor,features,mode},()=>grants,id=>{
        reads.push(id)
        return records.get(id)
      })
      assert.equal(reads.length,4)
      assert.deepEqual(result.receipts,reads)
      return [result.proposal,Number(result.aboveMargin),...result.slots]
    })
    for(const [,route,decision] of routed) assert.deepEqual(decision,fixed['DPHF'.indexOf(route)])
    return [fixed,...routed]
  })
}
const choices='[\n'+JSON.parse(panels).map(g=>JSON.stringify(allocate(g))).join(',\n')+'\n]\n'
const lock={'inputs.json':hash(read('inputs.json')),'policy.json':hash(read('policy.json')),'panels.json':hash(panels),'counts.json':hash(counts),'choices.json':hash(choices)}
if(root){
  assert.equal(plans.length,index)
  const matrix=bounded.join('\n')+'\n'
  lock['plans.ndjson']=hash(raw)
  lock['bounded.ndjson']=hash(matrix)
  writeFileSync(join(root,'bounded.ndjson'),matrix)
}
if(freeze){
  assert.ok(root)
  const write=(name,data)=>writeFileSync(join(here,name),data,{flag:'wx'})
  write('panels.json.gz',gzipSync(panels,{level:9}))
  write('choices.json.gz',gzipSync(choices,{level:9}))
  write('counts.json',counts)
  write('lock.json',JSON.stringify(lock,null,2)+'\n')
}
const saved=JSON.parse(read('lock.json'))
assert.equal(unpack('panels.json'),panels)
assert.equal(unpack('choices.json'),choices)
assert.equal(read('counts.json'),counts)
for(const [k,d] of Object.entries(lock)) assert.equal(d,saved[k])
console.log('Replayed',index,'private anchors and',index*6,'four-record route decisions')
