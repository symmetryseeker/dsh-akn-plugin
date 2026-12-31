import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {openPeerDisclosure,preparePeerContrast} from '../../../dist/client.js'

const file = p=>new URL(p,import.meta.url)
const text = p=>readFileSync(file(p),'utf8').replaceAll('\r\n','\n')
const sha = s=>createHash('sha256').update(s).digest('hex')
const id = x=>'sha256:'+sha(JSON.stringify(x))
const lock = JSON.parse(text('inputs.json'))
for (const [p,hash] of Object.entries(lock.files)) assert.equal(sha(text(p)),hash,p)
assert.equal(lock.sizes.length,38)
assert.equal(lock.sizes.reduce((x,y)=>x+y,0),817)
if (process.argv[2]==='--verify') {
  console.log('Frozen source calibration, code and target group sizes verified')
  process.exit(0)
}
const origins = JSON.parse(text('../contrast/inputs.json')).models.map(id)
const train = JSON.parse(text('../contrast/panels.json')).train.flat()
const calibration = train.map(([rows,outcome])=>({
  outcome, peers:rows.map(([choice,strong,margins],i)=>({origin:origins[i],choice,strong:!!strong,margins})),
}))
assert.equal(train.length,2928)
const stats = origins.map(()=>Array.from({length:4},()=>[1,1]))
for (const {peers,outcome} of calibration) peers.forEach((p,i)=>{
  stats[i][Number(p.strong)+2*Number(p.margins[p.choice][1]>0)][Number(p.choice===outcome)]++
})
const weights = stats.map(bands=>bands.map(([bad,good])=>Math.round(1e6*Math.max(0,Math.log(3*good/bad)))))
const scope = id(lock)
const engine = preparePeerContrast(scope,calibration)
let index = 0

// Simulate one authorized peer endpoint. No unrequested rows in the reply.
function respond([tag,all],request) {
  const first = request.length===1
  const ids = []
  if (!first) {
    assert.equal(request.length,2)
    const bits = (request[0]<<8)+request[1]
    assert.equal(bits & 0xe000,0x8000)
    for (let i=0;i<13;i++) if (bits&(1<<i)) ids.push(i)
  } else if (request[0]===1) {
    ids.push(...all.keys())
  } else assert.equal(request[0],0)
  const body = Buffer.alloc(Number(first)+4*ids.length)
  if (first) body[0] = tag
  ids.forEach((x,j)=>{
    const offset = Number(first)+4*j
    body.writeInt16BE(all[x][0],offset)
    body.writeInt16BE(all[x][1],offset+2)
  })
  return body
}

function decide(panel,local,receiver) {
  const {nominees,tags,margins} = panel
  const choices = tags.map(t=>nominees.indexOf(t&15))
  const own = choices[receiver]
  if (nominees.length===5 || margins.every(x=>x===null)) {
    const tally = nominees.map(()=>0)
    choices.forEach((c,i)=>{tally[c]+=weights[i][tags[i]>>4]})
    const best = Math.max(...tally)
    return tally[own]+405465>=best ? own : tally.indexOf(best)
  }
  const peers = choices.map((choice,i)=>({
    origin:origins[i],choice,strong:!!(tags[i]&16),
    margins:i===receiver ? nominees.map(j=>local[1][j]) : margins[i],
  }))
  return engine.review(scope,{scope,index:index++,peers}).specific[receiver]
}

function exchange(profiles,receiver,key,mode) {
  const local = profiles[receiver]
  const options = local[1].length
  const pin = id([scope,...key,receiver,mode])
  const run = openPeerDisclosure({scope:pin,receiver,mode,local:local[0],options,limit:216})
  let step = run.step(pin)
  let bytes = 0, rounds = 0
  const transcript = createHash('sha256')
  while (step.kind==='read') {
    const replies = step.slots.map(slot=>{
      assert.notEqual(slot,receiver)
      const body = respond(profiles[slot],step.request)
      bytes += step.request.byteLength+body.byteLength
      transcript.update(step.request).update(body)
      return {slot,scope:pin,body}
    })
    rounds++
    step = run.step(pin,replies)
  }
  assert.equal(step.kind,'done')
  assert.equal(bytes,step.bytes)
  assert.equal(rounds,step.rounds)
  return {answer:decide(step,local,receiver),bytes,rounds,trace:transcript.digest('hex')}
}
const panels = JSON.parse(text('panels.json'))
assert.deepEqual(panels.map(g=>g.length),lock.sizes)
const lines = ['group,item,receiver,arm,answer,bytes,rounds,trace']
for (const [g,block] of panels.entries()) {
  for (const [t,[profiles]] of block.entries()) {
    for (let i=0;i<5;i++) {
      const answers = {}
      for (const [arm,mode] of Object.entries({K:'tags',F:'full',T:'nominated',D:'dispute',G:'quorum'})) {
        const {answer,bytes,rounds,trace} = exchange(profiles,i,[g,t],mode)
        answers[arm] = answer
        lines.push([g,t,i,arm,answer,bytes,rounds,trace].join(','))
      }
      assert.equal(answers.D,answers.F)
      assert.equal(answers.D,answers.T)
    }
  }
}
engine.retire()
const output = lines.join('\n')+'\n'
if (process.argv[2]==='--write') writeFileSync(file('decisions.csv'),output,{flag:'wx'})
else {
  assert.equal(process.argv[2],'--check')
  assert.equal(text('decisions.csv'),output)
}
console.log('Verified equality of full, nominated and dispute decisions at 4,085 receiver positions.')
