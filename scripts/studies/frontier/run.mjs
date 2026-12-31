import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {prepareProbeFrontier} from '../../../dist/client.js'

const file=p=>new URL(p,import.meta.url)
const text=p=>readFileSync(file(p),'utf8').replaceAll('\r\n','\n')
const sha=s=>createHash('sha256').update(s).digest('hex')
const id=x=>'sha256:'+sha(JSON.stringify(x))
const lock=JSON.parse(text('inputs.json'))
for (const [p,h] of Object.entries(lock.files)) assert.equal(sha(text(p)),h,p)
const sum=xs=>xs.reduce((a,b)=>a+b,0)
const totals=Object.values(lock.bands).map(({sizes:s})=>[
  sum(s.fit),sum(s.gate),sum(s.stream.filter((_,i)=>i%4===0)),sum(s.stream.filter((_,i)=>i%4!==0))])
assert.deepEqual(totals,[[134,66,118,348],[66,33,60,175]])
if (process.argv[2]==='--verify') {
  console.log('Verified two public NQ views and 178 reserved pairs per policy')
  process.exit(0)
}

const panels=JSON.parse(text('panels.json'))
const roster=[0,1,2,3,4]
const ledgers=['band,tick,arm,mask,movable,counts,probe,delivery,source,priority']
const choices=['band,tick,receiver,C,P,S,B,F,E,U,D,A']
const forecasts={}
const methods={U:'rotate',D:'distance',A:'frontier'}
const bit=(state,field)=>state.map(r=>Number(r[field])).join('')
const pair=(group,i,j)=>sum(group.map(([, [f1]])=>{
  const d=f1[j]-f1[i]
  return d>=0?d*2:d*3
}))/(2000*group.length)

for (const [band,sets] of Object.entries(panels)) {
  const {fit,gate,stream}=sets
  for (const [k,g] of Object.entries(sets)) assert.deepEqual(g.map(x=>x.length),lock.bands[band].sizes[k])
  const ordering=groups=>{
    const scores=roster.map(i=>sum(groups.flat().map(row=>row[1][0][i])))
    return roster.slice().sort((a,b)=>scores[b]-scores[a]||a-b)
  }
  const rank=ordering(fit)
  const sources=roster.map(i=>rank.find(j=>j!==i))
  const anchor=ordering(fit.concat(gate))[0]
  forecasts[band]={rank,sources,anchor}
  const handles={}
  for (const [arm,method] of Object.entries(methods)) {
    const scope=id([lock,band,method,fit,gate,sources])
    const key=(phase,t)=>id([scope,phase,t])
    const schedule=stream.map((group,t)=>({cluster:key('stream',t),size:group.length}))
    const run=prepareProbeFrontier({scope,method,origins:lock.models.map(id),sources,schedule,
      budget:totals[band==='direct'?0:1][2],fit:fit.map((_,t)=>key('fit',t)),
      prior:gate.map((g,t)=>({cluster:key('gate',t),values:roster.map(i=>pair(g,i,sources[i]))}))})
    handles[arm]={scope,schedule,run,queue:new Map()}
  }
  for (const [tick,group] of stream.entries()) {
    const flags={}
    for (const [arm,h] of Object.entries(handles)) {
      const {scope,schedule,run,queue}=h
      const receipt=queue.get(tick)?.()??null
      queue.delete(tick)
      const {current,probe}=run.next(scope,{scope,cluster:schedule[tick].cluster,tick,receipt})
      const mask=bit(current,'open')
      flags[arm]=mask
      const movable=bit(current,'movable')
      const priority=current.map(r=>r.distance).join('|')
      ledgers.push([band,tick,arm,mask,movable,current.map(r=>r.n).join('|'),
        probe?.receiver??'',receipt?tick-3:'',probe?.source??'',priority].join(','))
      if (probe) {
        const {receiver,source,size,cluster}=probe
        // The allocator sees one directed pair only, at the registered time.
        queue.set(probe.tick,()=>({scope,receiver,source,size,cluster,value:pair(group,receiver,source)}))
      }
    }
    if (tick%4===0) continue
    const frozen=bit(handles.A.run.initial,'open')
    for (const i of roster) {
      const select=mask=>mask[i]==='1'?sources[i]:i
      choices.push([band,tick,i,i,i,anchor,sources[i],select(frozen),select(frozen),
        select(flags.U),select(flags.D),select(flags.A)].join(','))
    }
  }
  for (const h of Object.values(handles)) h.run.retire()
}
assert.equal(choices.length,1+519*5)
assert.equal(ledgers.length,1+694*3)
for (const [path,content] of [['sources.json',JSON.stringify(forecasts,null,2)+'\n'],
  ['ticks.csv',ledgers.join('\n')+'\n'],['choices.csv',choices.join('\n')+'\n']]) {
  if (process.argv[2]==='--write') writeFileSync(file(path),content,{flag:'wx'})
  else {
    assert.equal(process.argv[2],'--check')
    assert.equal(text(path),content)
  }
}
console.log('Verified frozen sources, 2,082 ticks and all routing decisions without test grades.')
