// Independent replay from archived features. No candidate source code is executed.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const file = name => readFileSync(new URL(name, import.meta.url))
const csv = name => file(name+'.csv').toString().trim().split(/\r?\n/).slice(1).map(x => x.split(','))
const json = name => JSON.parse(file(name+'.json'))
const hash = data => createHash('sha256').update(data).digest()
const range = n => Array.from({length:n}, (_,i) => i)
const check = (a,b) => assert.ok(Math.abs(a-b)<1e-7, a+' vs '+b)
const report = json('summary'), bounds = json('frontier'), meta = json('source')
const dates = csv('daily')
const checks = csv('checks'), labels = csv('verdicts')
const models = range(16)
const rows = new Map()
for (const name of ['checks','verdicts']) assert.equal(hash(file(name+'.csv')).toString('hex'),meta[name])
for (const [k,[id,day,host,level,i,a,b,z]] of checks.entries()) {
  const [q,m,v] = labels[k]
  assert.equal(q,id)
  assert.equal(m,i)
  const j = ['easy','medium','hard'].indexOf(level)*2 + Number(z)
  const row = {id,day,i:+i,a:+a,b:+b,cell:j,y:[...v].map(Number)}
  if (!rows.has(id)) rows.set(id,[])
  assert.equal(rows.get(id).length,+i)
  rows.get(id).push(row)
}
const ids = Array.from(rows.keys())
const train = ids.filter(q=>rows.get(q)[0].day<'2024-01-01')
  .sort((a,b)=>Buffer.compare(hash('aen37/'+a),hash('aen37/'+b)))
const test = ids.filter(q=>rows.get(q)[0].day>='2024-01-01').sort()
assert.equal(train.length,326)
assert.equal(test.length,554)
const empty = () => range(6).map(()=>[0,0,0])
function observe(packet,row) {
  const {a,b,cell,y} = row
  if (a===b) return
  packet[cell][2]++
  if (y[b]>y[a]) packet[cell][0]++
  if (y[a]>y[b]) packet[cell][1]++
}
const utility = packet => packet.map(([g,l,m])=>100*g-150*l-m)
const full = models.map(i=>{
  const packet = empty()
  for (const q of train) observe(packet,rows.get(q)[i])
  return utility(packet)
})
const configs = models.map(r=>{
  const packets = models.map(empty)
  const all = empty()
  for (const [j,q] of train.entries()) {
    const i = (j+r)%16
    const row = rows.get(q)[i]
    observe(packets[i],row)
    observe(all,row)
  }
  assert.deepEqual(packets,report.network[r].packets)
  const own = packets.map(utility)
  const direct = utility(all)
  return models.map(i=>range(6).map(c=>{
    const total = own.reduce((s,a)=>s+a[c],0)
    const shift = own.reduce((s,a,j)=>s+a[i===j?c:(c+5)%6],0)
    assert.equal(total,direct[c])
    return [own[i][c],total,shift,full[i][c],direct[c]]
  }))
})
const fingerprint = createHash('sha256')
const totals = new Map()
const size = Object.fromEntries(dates.map(([date,n])=>[date,Number(n)]))
const profile = {}
for (const name of Object.keys(bounds)) {
  profile[name] = {dist:{},reach:[0,0,0]}
}
for (const q of test) for (const {day,i,a,b,cell,y} of rows.get(q)) {
  if (!totals.has(day)) totals.set(day, Array(27).fill(0))
  const counts = totals.get(day)
  for (const config of configs) {
    const acts = [0,a,b,...config[i][cell].map(x=>x>0?b:a)]
    fingerprint.update(Buffer.from(acts))
    counts[0]++
    for (const [j,t] of acts.entries()) counts[1+j] += y[t]
    const s = acts[4]
    let cursor = 9
    for (const j of [0,1,2,3,5,6]) {
      const d = acts[j]
      counts[cursor++] += Number(y[s]>y[d])
      counts[cursor++] += Number(y[s]<y[d])
      counts[cursor++] += Number(s!==d)
    }
    for (const [name,j] of [['private',3],['central',2]]) {
      const weight = 1000/(size[day]*dates.length)
      const {dist,reach} = profile[name]
      const base = y[acts[j]], key = base+','+y.reduce((x,z)=>x+z)
      dist[key] = (dist[key]??0)+weight
      if (!base) {
        if (y[s]) reach[0]+=weight
        if (y[a]||y[b]) reach[1]+=weight
        if (y.includes(1)) reach[2]+=weight
      }
    }
  }
}
assert.equal(fingerprint.digest('hex'),report.fingerprint)
assert.equal(totals.size,64)
let utilityPrimary = 0
for (const [day,...record] of dates) {
  const daily = totals.get(day)
  assert.deepEqual(daily,record.map(Number))
  const [g,l,m] = daily.slice(18,21)
  utilityPrimary += ((1000*g-1500*l-10*m)/daily[0]-1)/64
}
check(utilityPrimary,report.overall.sharedVs.private.V)
console.log('Verified all 1,134,592 action indices, packets, 64 paired ledgers and the primary utility.')

// Hypergeometric prefixes instead of the Python recursion. Given j rejected
// candidates, sum all compositions of the first j and the two possible next types.
function choose(n,k) {
  if (k<0 || k>n) return 0
  let c=1
  for (let i=1;i<=k;i++) c=c*(n+1-i)/i
  return c
}
function probes(d,k,t,f,common) {
  const good=k-d, bad=9-good
  let pass=0, fail=0, tests=1
  for (let j=0;j<9;j++) for (let x=0;x<=j;x++) {
    const y=j-x
    const prefix=choose(good,x)*choose(bad,y)/choose(9,j)
    if (!prefix) continue
    const nr=x+d, nw=y+1-d
    const iid = f**nr * t**nw
    const linked = (nr?f:1)*(nw?t:1)
    tests += prefix*((1-common)*iid+common*linked)
    pass += prefix*(good-x)/(9-j)*(1-f)*((1-common)*iid+common*linked*Number(!nr))
    fail += prefix*(bad-y)/(9-j)*(1-t)*((1-common)*iid+common*linked*Number(!nw))
  }
  return [(1-d)*pass,d*fail,pass+fail,tests]
}
for (const [name,{dist,reach}] of Object.entries(profile)) {
  const {distribution,grid,bounds:limits}=bounds[name]
  for (const [key,v] of Object.entries(distribution)) check(dist[key]??0,v)
  for (const [j,key] of ['adopt','binary','ten'].entries()) {
    check(reach[j],limits.recoverable[key])
    check(.99*reach[j]-1,limits.ceilingV[key])
  }
  assert.equal(grid.length,60)
  for (const x of grid) {
    const totals = [0,0,0,0]
    for (const [key,w] of Object.entries(dist)) {
      const p = probes(...key.split(',').map(Number),x.t,x.f,x.common)
      p.forEach((v,i)=>{totals[i]+=v*w})
    }
    const [g,l,m,cost] = totals
    const v=g-1.5*l-.01*m-1
    check(x.gain,g)
    check(x.loss,l)
    check(x.changes,m)
    check(x.checks,cost/1000)
    check(x.VfreeChecks,v)
    check(x.V,v-.001*cost)
    check(x.priceAtTen,(v-10)/cost)
  }
}
console.log('Verified both oracle decompositions and all 120 sensitivity rows via prefix enumeration.')
