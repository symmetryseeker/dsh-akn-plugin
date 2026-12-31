import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {preparePeerContrast} from '../../../dist/client.js'

const file = path=>new URL(path,import.meta.url)
const text = path=>readFileSync(file(path),'utf8').replaceAll('\r\n','\n')
const sha = s=>createHash('sha256').update(s).digest('hex')
const id = x=>'sha256:'+sha(JSON.stringify(x))
const lock = JSON.parse(text('inputs.json'))
for (const [path,hash] of Object.entries(lock.files)) assert.equal(sha(text(path)),hash,path)
for (const [key,n,m] of [['train',60,2928],['test',132,7114]]) {
  const sizes = lock.groups[key].sizes
  assert.equal(sizes.length,n)
  assert.equal(sizes.reduce((x,y)=>x+y,0),m)
}
if (process.argv[2]==='--verify') {
  console.log('Study 66 sources, algorithms and category split verified')
  process.exit(0)
}
const panels = JSON.parse(text('panels.json'))
for (const split of ['train','test']) {
  assert.deepEqual(panels[split].map(x=>x.length),lock.groups[split].sizes)
}
const origins = lock.models.map(id)
const peers = rows=>rows.map(([choice,strong,margins],i)=>({
  origin:origins[i],choice,strong:strong===1,margins,
}))
const calibration = panels.train.flat().map(([rows,outcome])=>({peers:peers(rows),outcome}))
const hit = origins.map(()=>0)
function tier(p,fine) {
  return Number(p.strong)+(fine && p.margins[p.choice][1]>0 ? 2:0)
}
function weights(fine) {
  const counts = origins.map(()=>Array.from({length:fine?4:2},()=>[1,1]))
  for (const row of calibration) row.peers.forEach((p,i)=>{
    const correct = Number(row.outcome===p.choice)
    if (!fine) hit[i]+=correct
    counts[i][tier(p,fine)][correct]++
  })
  return counts.map(bands=>bands.map(([bad,good])=>Math.round(1e6*Math.max(0,Math.log(3*good/bad)))))
}
const H = weights(false), K = weights(true)
const strongest = hit.indexOf(Math.max(...hit))
function controls(ps) {
  const votes = ps.map(p=>p.choice)
  function select(table, fine) {
    const sums = Array(Math.max(...votes)+1).fill(0)
    ps.forEach((p,i)=>{ sums[p.choice] += table ? table[i][tier(p,fine)] : 1 })
    const best = Math.max(...sums)
    return votes.map(q=>sums[q]+(table?405465:0)>=best?q:sums.indexOf(best))
  }
  return {L:votes,S:votes.map(()=>votes[strongest]),V:select(null,false),H:select(H,false),K:select(K,true)}
}
const scope = id([lock,panels.train])
const engine = preparePeerContrast(scope,calibration)
const lines = ['group,position,L,S,V,H,K,R,M,D,A']
let index = 0
for (const [group,rows] of panels.test.entries()) {
  for (const [position,[profiles]] of rows.entries()) {
    const p = peers(profiles)
    const result = engine.review(scope,{scope,index:index++,peers:p})
    const decisions = {...controls(p),R:result.raw,M:result.pooled,D:result.unguarded,A:result.specific}
    const answers = Object.values(decisions).map(arr=>{
      assert.equal(arr.length,5)
      assert.ok(arr.every(x=>decisions.L.includes(x)))
      return arr.join('')
    })
    lines.push([group,position,...answers].join(','))
  }
}
engine.retire()
assert.equal(index,7114)
const result = lines.join('\n')+'\n'
if (process.argv[2]==='--write') writeFileSync(file('decisions.csv'),result,{flag:'wx'})
else {
  assert.equal(process.argv[2],'--check')
  assert.equal(text('decisions.csv'),result)
}
console.log('Replayed 7,114 items at five receiver positions, without revealing test grades to the policies.')
