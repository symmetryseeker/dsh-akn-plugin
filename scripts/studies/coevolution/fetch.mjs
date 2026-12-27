import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {hash,names,pins} from './benchmark.mjs'
import assert from 'node:assert/strict'

const dir=process.argv[2]??'.work/study03'
mkdirSync(dir,{recursive:true})
const sources=[...names,'tracking_shuffled_objects_seven_objects']
const digests=[...pins,'b59fd05b850c37cf57cb514ae1e6975c00b1638ade2291722056b2af3c54084d']
for(const [i,name] of sources.entries()){
  const path=join(dir,name+'.json')
  const exists=existsSync(path)
  let raw
  if(exists)raw=readFileSync(path,'utf8')
  else{
    const r=await fetch('https://raw.githubusercontent.com/suzgunmirac/BIG-Bench-Hard/main/bbh/'+name+'.json',{signal:AbortSignal.timeout(45000)})
    if(!r.ok)throw Error(name+' returned '+r.status)
    raw=await r.text()
  }
  assert.equal(hash(raw),digests[i],name+' data changed')
  if(!exists)writeFileSync(path,raw,{flag:'wx'})
  console.log('Verified',name)
}
