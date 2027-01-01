import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {prepareCorrectionIndex,correctionDigest} from '../../../dist/client.js'

const here=fileURLToPath(new URL('.',import.meta.url))
const root=process.argv[2]??here
const hash=x=>createHash('sha256').update(x).digest('hex')
const read=(dir,file)=>readFileSync(join(dir,file),'utf8').replaceAll('\r\n','\n')
function route([,token,panel]){
  assert.equal(hash('aen102/v1/'+JSON.stringify(panel)),token)
  const scope='sha256:'+token
  const receipts=new Map()
  const entries=panel.flatMap((row,source)=>row[3].map(([features,gains],cut)=>{
    const info={scope,source,cut,features}
    const id=correctionDigest(info,gains)
    receipts.set(id,gains)
    return {...info,id}
  }))
  const listed=new Set(receipts.keys())
  assert.equal(listed.size,32)
  const select=prepareCorrectionIndex([...entries,...entries].reverse())
  return panel.map((row,receiver)=>{
    const access={scope,receiver,listed,readable:listed,withdrawn:new Set()}
    return ['diverse','private','nearest','fixed'].map(mode=>{
      const reads=[]
      const result=select({scope,receiver,features:row[2],mode},()=>access,id=>{
        reads.push(id)
        return receipts.get(id)
      })
      assert.equal(reads.length,4)
      assert.deepEqual(reads,result.receipts)
      return [result.action,...result.slots]
    })
  })
}
const files=['panels.json','counts.json']
const lock=Object.fromEntries(files.map(key=>[key,hash(read(root,key))]))
const panels=JSON.parse(read(root,'panels.json'))
const allocated='[\n'+panels.map(group=>JSON.stringify(route(group))).join(',\n')+'\n]\n'
lock['choices.json']=hash(allocated)
if(root!==here) lock['predictions.ndjson']=hash(read(root,'predictions.ndjson'))
if(process.argv[3]==='--freeze'){
  assert.ok(root!==here)
  const write=(name,body)=>writeFileSync(join(here,name),body,{flag:'wx'})
  for(const key of files) write(key,read(root,key))
  write('choices.json',allocated)
  write('lock.json',JSON.stringify(lock,null,2)+'\n')
}else{
  const saved=JSON.parse(read(here,'lock.json'))
  assert.equal(read(here,'choices.json'),allocated)
  for(const key of Object.keys(lock)) assert.equal(lock[key],saved[key])
}
console.log('Verified',panels.length,'isolated networks and',panels.length*8*4,'allocations')
