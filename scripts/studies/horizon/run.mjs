import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {prepareProbeHorizon} from '../../../dist/client.js'

const file=name=>new URL(name,import.meta.url)
const read=name=>readFileSync(file(name),'utf8').replaceAll('\r\n','\n')
const sha=x=>createHash('sha256').update(x).digest('hex')
const id=x=>'sha256:'+sha(JSON.stringify(x))
const lock=JSON.parse(read('inputs.json'))
for (const [p,h] of Object.entries(lock.files)) assert.equal(sha(read(p)),h,p)
const bands=Object.keys(lock.groups)
const unique=key=>[...new Set(bands.flatMap(l=>lock.groups[l][key].map(([d])=>d)))].sort()
const phases=['fit','gate','stream'].map(unique),clock=phases[2]
assert.deepEqual(phases.map(p=>p.length),[93,47,327])
assert.equal(new Set(phases.flat()).size,467)
const sum=xs=>xs.reduce((s,x)=>s+x,0)
const counts=[0,0,0,0]
for (const lang of bands) {
  const {fit,gate,stream}=lock.groups[lang]
  counts[0]+=sum(fit.map(r=>r[1]))
  counts[1]+=sum(gate.map(r=>r[1]))
  for (const [d,n] of stream) counts[clock.indexOf(d)%4?3:2]+=n
}
assert.deepEqual(counts,[562,384,398,1499])
if (process.argv[2]==='--verify') {
  console.log('Verified five WMT directions and 467 disjoint document groups')
  process.exit(0)
}

const arms={U:'rotate',D:'distance',A:'frontier',H:'single',T:'horizon',R:'optional'}
const slots=[0,1,2,3,4]
const ledger=['lang,tick,arm,mask,owner,h,priority,returned,spent']
const choices=['lang,tick,receiver,P,S,B,F,U,D,A,H,T,R']
const sources={}
const data=JSON.parse(read('panels.json'))
const pair=([,cols],i,j)=>{
  const a=cols[i][0],b=cols[j][0]
  return sum(a.map((x,t)=>{const d=b[t]-x;return d*(d>=0?2:3)}))/(2000*a.length)
}
const ranking=rows=>{
  const values=slots.map(i=>sum(rows.map(([,cols])=>sum(cols[i][0]))))
  return slots.slice().sort((a,b)=>values[b]-values[a]||a-b)
}
for (const lang of bands) {
  const panel=data[lang]
  for (const [part,rows] of Object.entries(panel))
    assert.deepEqual(rows.map(([d,c])=>[d,c[0][0].length]),lock.groups[lang][part])
  const {fit,gate,stream}=panel
  const rank=ranking(fit),anchor=ranking([...fit,...gate])[0]
  const peers=slots.map(i=>rank.find(j=>j!==i))
  sources[lang]={rank,anchor,peers}
  const size=new Map(lock.groups[lang].stream),lookup=new Map(stream.map(row=>[row[0],row]))
  const schedule=clock.map(d=>({doc:'sha256:'+d,size:size.get(d)??0}))
  const budget=sum(schedule.map((x,t)=>t%4===0?x.size:0))
  const history=rows=>rows.map(row=>({doc:'sha256:'+row[0],values:slots.map(i=>pair(row,i,peers[i]))}))
  const common={sources:peers,origins:lock.models.map(id),schedule,budget,fit:history(fit),gate:history(gate)}
  const policies=Object.fromEntries(Object.entries(arms).map(([arm,method])=>{
    const scope=id([lock,lang,method,common])
    return [arm,{scope,run:prepareProbeHorizon({...common,scope,method}),due:new Map()}]
  }))
  for(const [tick,{doc,size}] of schedule.entries()) {
    const masks={}
    for (const [arm,{scope,run,due}] of Object.entries(policies)) {
      const receipt=due.get(tick)?.()??null
      due.delete(tick)
      const {mask,decision,probe,spent}=run.next(scope,{scope,tick,doc,receipt})
      masks[arm]=mask
      if (probe) {
        const {receiver,source}=probe
        due.set(probe.tick,()=>({scope,doc,size,receiver,source,
          value:pair(lookup.get(clock[tick]),receiver,source)}))
      }
      ledger.push([lang,tick,arm,mask.map(Number).join(''),decision?.receiver??'',decision?.h??'',
        decision?.priority??'',receipt?tick-3:'',spent].join(','))
      if (tick===clock.length-1) assert.ok(arm==='R'?spent<=budget:spent===budget)
    }
    if (size && tick%4) for (const i of slots) {
      const choose=flags=>flags[i]?peers[i]:i
      choices.push([lang,tick,i,i,anchor,peers[i],choose(policies.T.run.initial),
        ...Object.values(masks).map(choose)].join(','))
    }
  }
  for (const p of Object.values(policies)) p.run.retire()
}
for (const [name,s] of [['sources.json',JSON.stringify(sources,null,2)+'\n'],
    ['ticks.csv',ledger.join('\n')+'\n'],['choices.csv',choices.join('\n')+'\n']]) {
  if (process.argv[2]==='--write') writeFileSync(file(name),s,{flag:'wx'})
  else {
    assert.equal(process.argv[2],'--check')
    assert.equal(read(name),s)
  }
}
console.log('Verified allocations and document choices before grading.')
