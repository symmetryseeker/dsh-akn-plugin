// Offline proxy only. No consultation of the reward columns or live instruments.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { compareActionEffects } from '../../../dist/client.js'

const [old,root] = process.argv.slice(2,4)
const read = p=>JSON.parse(readFileSync(p))
const hash = p=>createHash('sha256').update(readFileSync(p)).digest('hex')
const source = join(old,'choices.json')
const previous = read(new URL('../trajectory/lock.json',import.meta.url))
assert.equal(hash(source),previous.choices)
const choices = read(source)
const actions = join(root,'effects.json')
const tasks = read(actions)
assert.equal(choices.length,210)
assert.equal(tasks.length,210)
const counts = Array.from({length:3},()=>[0,0,0,0,0])
const rows = choices.map(([domain,,,panels],t)=>{
  const traces = tasks[t]
  const cache = new Map()
  const compare = (i,j)=>{
    const key=i*12+j
    if(!cache.has(key)) cache.set(key,compareActionEffects(traces[i].calls,traces[j].calls))
    return cache.get(key)
  }
  return panels.map((windows,m)=>{
    const peers=[0,1,2].filter(x=>x!==m)
    return windows.map(([d,r,,novel],w)=>{
      const donor=Math.floor(d/4)
      assert.equal(Math.floor(r/4),m)
      let group=0
      if(donor!==m){
        const effect=compare(r,d)
        if(effect==='unknown') group=1
        else if(effect==='same') group=2
        else {
          // The two peer trials vary fastest, with the right-hand peer innermost.
          const ids=[4*peers[0]+Math.floor(w/4)%4,4*peers[1]+w%4]
          assert.ok(ids.includes(d))
          const other=ids.find(k=>k!==d)
          group=traces[other].clean && compare(d,other)==='same' ? 4 : 3
        }
      } else assert.equal(d,r)
      counts[domain][group]++
      return [novel?r:d,group===2?d:r,group===2||group===4?d:r,group]
    })
  })
})
const dest=join(root,'routes.json')
writeFileSync(dest,JSON.stringify(rows)+'\n')
const commitment={source:previous.choices,effects:hash(actions),routes:hash(dest),counts}
const path=new URL('lock.json',import.meta.url)
if(process.argv[4]==='--freeze') writeFileSync(path,JSON.stringify(commitment,null,2)+'\n',{flag:'wx'})
else assert.deepEqual(commitment,read(path))
console.log(commitment)
