// Study 39. Explicitly compare every correct-vs-incorrect historical pair.
// Average each potential pair of output indices under a common ordering.
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

const read = name=>readFileSync(new URL(name,import.meta.url))
const hash = x=>createHash('sha256').update(x).digest()
const csv = name=>read(name+'.csv').toString().trim().split(/\r?\n/).slice(1).map(l=>l.split(','))
const result = JSON.parse(read('filtering.json'))
const close = (a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' vs '+b)
const seq = n=>Array.from({length:n},(_,k)=>k)
const ids = seq(16), bits = seq(6), positions = seq(10)
const checks = csv('checks'), flags = csv('flags'), verdicts = csv('verdicts')
assert.equal(hash(read('flags.csv')).toString('hex'),result.features)
const lookup = new Map(), byDate = new Map()
for (const [j,[q,date,site,level,m,a,b]] of checks.entries()) {
  for (const r of [flags[j],verdicts[j]]) assert.deepEqual(r.slice(0,2),[q,m])
  if (!lookup.has(q)) lookup.set(q,[])
  lookup.get(q).push({date,i:+m,b:+b,x:[...Buffer.from(flags[j][2],'hex')],y:[...verdicts[j][2]].map(Number)})
  byDate.set(date,(byDate.get(date)??0)+1)
}
const train = [...lookup.keys()].filter(q=>lookup.get(q)[0].date<'2024')
  .sort((a,b)=>Buffer.compare(hash('aen37/'+a),hash('aen37/'+b)))
const test = [...lookup.keys()].filter(q=>lookup.get(q)[0].date>='2024').sort()
const empty = ()=>bits.map(()=>[0,0])
function vote({x,y},counts) {
  for (const a of positions) if (y[a]) for (const b of positions) if (!y[b]) {
    for (const j of bits) if ((x[a]^x[b]) & (1<<j)) {
      counts[j][x[a] & (1<<j) ? 0 : 1]++
    }
  }
}
const full = ids.map(empty)
for (const q of train) for (const row of lookup.get(q)) vote(row,full[row.i])
function rule(packets,receiver=-1) {
  return bits.map(j=>{
    let d=0
    for (const [i,p] of packets.entries()) {
      const [w,l] = p[receiver<0 || receiver===i ? j : (j+5)%6]
      d+=w-l
    }
    return Math.abs(d)<5 ? 0 : Math.sign(d)
  })
}
const configs = ids.map(r=>{
  const packets = ids.map(empty)
  for (const [j,q] of train.entries()) {
    const i = (j+r)%16
    vote(lookup.get(q)[i],packets[i])
  }
  assert.deepEqual(packets,result.packets[r])
  assert.deepEqual(rule(packets),result.rules[r])
  return ids.map(i=>[rule([packets[i]]),rule(packets),rule(packets,i),rule([full[i]])])
})
const fingerprint = createHash('sha256')
const columns = ['private','shared','shift','full']
const stats = columns.map(()=>[0,0,0,0])
let g=0,l=0
const refused = [0,0,0,0,0], total = [0,0,0,0,0]
for (const q of test) for (const {date,i,b,x,y} of lookup.get(q)) {
  const weight = 1000/(64*16*byDate.get(date))
  for (const cfg of configs) {
    const selected = cfg[i].map((r,k)=>{
      const loss = x.map(v=>bits.filter(j=>r[j] && (v&(1<<j) ? 1 : -1)!==r[j]).length)
      const allowed = positions.filter(j=>loss[j]===Math.min(...loss))
      const buf=Buffer.alloc(2)
      buf.writeUInt16LE(allowed.reduce((s,j)=>s+(1<<j),0))
      fingerprint.update(buf)
      const swap = !allowed.includes(b)
      if (k===1) {
        for (const j of positions) {
          total[y[j]]+=weight
          if (!allowed.includes(j)) refused[y[j]]+=weight
        }
        total[2+y[b]]+=weight
        if (swap) refused[2+y[b]]+=weight
        if (!y[b] && y.includes(1)) {
          total[4]+=weight
          if (swap) refused[4]+=weight
        }
      }
      const s=stats[k]
      s[3]+=weight
      if (!swap) return [b]
      s[2]+=weight
      let reach=1
      for (let left=9;left>=allowed.length;left--) {
        s[3]+=weight*reach
        reach*=1-allowed.length/left
      }
      for (const j of allowed) {
        if (y[j]>y[b]) s[0]+=weight/allowed.length
        if (y[j]<y[b]) s[1]+=weight/allowed.length
      }
      return allowed
    })
    const [p,s] = selected
    const n = new Set([...p,...s]).size
    for (const a of p) for (const z of s) {
      if (y[a]===y[z]) continue
      const mass = (p.includes(z)?0:1/p.length)+(s.includes(a)?0:1/s.length)
      if (y[z]>y[a]) g+=weight*mass/n
      else l+=weight*mass/n
    }
  }
}
assert.equal(fingerprint.digest('hex'),result.fingerprint)
for (const [i,[gain,loss,m,c]] of stats.entries()) {
  const ref = result.againstB[columns[i]]
  close(ref.gain,gain)
  close(ref.loss,loss)
  close(ref.switch,m)
  close(ref.checks,c/1000)
  close(ref.V,gain-1.5*loss-.01*m-.001*c-Number(i===1||i===2))
}
const pair = result.sharedVsPrivate
close(g,pair.gain)
close(l,pair.loss)
close(pair.V,g-1.5*l-.01*(stats[1][2]-stats[0][2])-.001*(stats[1][3]-stats[0][3])-1)
for (const [j,name] of ['allBad','allGood','defaultBad','defaultGood','recoverableBad'].entries()) {
  close(refused[j]/total[j],result.refusal[name])
}
console.log('Verified all study 39 historical votes, 567,296 acceptance masks and coupled outcomes.')
