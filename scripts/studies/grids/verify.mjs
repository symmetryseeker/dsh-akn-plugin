// Independent replay of transmitted programs, private/static 8-entry prefixes,
// label scoring and all matched deletions. Python owns the exhaustive search.
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const read = name => readFileSync(new URL(name,import.meta.url))
const json = name => JSON.parse(read(name+'.json'))
const gz = name => JSON.parse(gunzipSync(read(name+'.json.gz')))
const hash = text => createHash('sha256').update(text).digest('hex')
const csv = name => {
  const [head,...lines]=read(name+'.csv').toString().trim().split(/\r?\n/).map(x=>x.split(','))
  return lines.map(r=>Object.fromEntries(head.map((h,i)=>[h,r[i]])))
}
const close = (x,y) => assert.ok(Math.abs(x-y)<1e-7,[x,y].join(' vs '))
const {programs,cards} = json('messages')
const history = gz('history'), panels = {...gz('queries'),natural:gz('natural')}
const owners = Object.keys(history).sort((a,b)=>hash('aen40/owner/'+a).localeCompare(hash('aen40/owner/'+b)))
const range = n=>Array.from({length:n},(_,i)=>i)
const transpose = g=>range(g[0].length).map(j=>g.map(r=>r[j]).join(''))
const compress = g=>g.filter((r,i)=>!i||r!==g[i-1])
const adj = [[1,0],[-1,0],[0,1],[0,-1]]
function op(g,name) {
  const h=g.length,w=g[0].length
  const hist=Array(10).fill(0)
  for(const ch of g.join('')) hist[Number(ch)]++
  const colors=range(10).filter(i=>hist[i]).sort((a,b)=>hist[b]-hist[a]).map(String)
  const bg=colors[0], rare=colors.slice().sort((a,b)=>hist[b]===hist[a]?+a-+b:hist[a]-hist[b])[0]
  const flip=x=>x.map(s=>[...s].reverse().join(''))
  const xy=range(w*h).filter(i=>g[Math.floor(i/w)][i%w]!==bg)
  const crop=ids=>{
    if(!ids.length) return null
    const xs=ids.map(i=>i%w),ys=ids.map(i=>Math.floor(i/w))
    return g.slice(Math.min(...ys),Math.max(...ys)+1).map(s=>s.slice(Math.min(...xs),Math.max(...xs)+1))
  }
  function groups(match) {
    const seen=new Set(),parts=[]
    for (let j=0;j<h*w;j++) {
      if(seen.has(j)||!match(g[Math.floor(j/w)][j%w])) continue
      const q=[j]
      seen.add(j)
      for (const i of q) for (const [dx,dy] of adj) {
        const y=Math.floor(i/w)+dy,x=i%w+dx,k=y*w+x
        if(x>=0&&y>=0&&x<w&&y<h&&!seen.has(k)&&match(g[y][x])) {
          q.push(k);seen.add(k)
        }
      }
      parts.push(q)
    }
    return parts
  }
  if(name==='id') return g
  if(name==='crop') return crop(xy)
  if(name==='crop-rare') return crop(range(h*w).filter(i=>g[Math.floor(i/w)][i%w]===rare))
  if(name==='lr') return flip(g)
  if(name==='ud') return g.slice().reverse()
  if(name==='transpose') return transpose(g)
  if(name==='cw') return flip(transpose(g))
  if(name==='ccw') return transpose(g).reverse()
  if(name==='half') return flip(g).reverse()
  if(name==='anti') return flip(transpose(g)).reverse()
  if(name==='compress') return transpose(compress(transpose(compress(g))))
  if(name==='largest') return crop(groups(c=>c!==bg).sort((a,b)=>b.length-a.length)[0]||[])
  if(name==='non-bg-count') return xy.length&&xy.length<=30?[colors[1].repeat(xy.length)]:null
  if(name==='up2'||name==='up3') {
    const n=Number(name.at(-1))
    return g.flatMap(r=>Array(n).fill([...r].map(x=>x.repeat(n)).join('')))
  }
  if(name==='mirror-x'||name==='mirror-y'||name==='mirror-both') {
    const a=name==='mirror-y'?g:g.map((r,i)=>r+flip([r])[0])
    return name==='mirror-x'?a:a.concat(a.slice().reverse())
  }
  if(name==='gravity-down') return transpose(transpose(g).map(s=>s.replaceAll(bg,'').padStart(h,bg)))
  if(name==='majority') return Array(h).fill(bg.repeat(w))
  if(name.startsWith('hole-')) {
    const a=g.map(s=>[...s])
    for(const part of groups(c=>c===bg)) {
      if(part.some(i=>i<w||i>=w*(h-1)||i%w===0||i%w===w-1)) continue
      for(const i of part) a[Math.floor(i/w)][i%w]=name.at(-1)
    }
    return a.map(r=>r.join(''))
  }
  if(name.startsWith('paint-')) return g.map(r=>[...r].map(c=>c!==bg?name.at(-1):c).join(''))
  if(name.startsWith('mask-rare-')) return g.map(r=>r.replaceAll(rare,name.at(-1)))
  if(name==='remove-lines') {
    const keep=r=>new Set(r).size>1
    const cols=transpose(g).map(keep)
    const result=g.filter(keep).map(r=>[...r].filter((x,j)=>cols[j]).join(''))
    return result.length&&result[0].length?result:null
  }
  if(name==='invert') return colors.length===2?g.map(r=>[...r].map(c=>c===bg?colors[1]:bg).join('')):null
  throw Error('program outside independent subset '+name)
}
function run(s,id,limit) {
  let g=s.split('/')
  for(const p of programs[id].split('|')) {
    g=op(g,p)
    if(!g || Math.max(g.length,g[0].length)>limit) return null
  }
  return g.join('/')
}
function describe(examples) {
  const descriptors=examples.map(([x,y])=>{
    const [a,b]=[x,y].map(s=>s.split('/'))
    const dh=b.length-a.length,dw=b[0].length-a[0].length
    const dst=new Set(b.join(''))
    return [!dh&&!dw?'same':dh>=0&&dw>=0?'grow':dh<=0&&dw<=0?'shrink':'mixed',
            String(Math.min(3,dst.size)),[...dst].every(c=>x.includes(c))?'known':'new']
  })
  return [0,1,2].map(k=>descriptors.every(d=>d[k]===descriptors[0][k])?descriptors[0][k]:'*')
}
for (const [f,node,i,key,valid] of cards) {
  const samples=history[f]
  assert.equal(owners.indexOf(f)%4,node)
  assert.deepEqual(describe(samples.slice(0,4)),key)
  assert.ok(samples.slice(0,4).every(([x,y])=>run(x,i,40)===y))
  assert.equal(samples.slice(4).every(([x,y])=>run(x,i,40)===y),valid)
}
const bank=cards.filter(c=>c[4])
function rank(available,d) {
  const by=new Map()
  for(const [,,id,key] of available) {
    const sim=parseInt(key.map((v,i)=>Number(v===d[i])).join(''),2)
    if(!by.has(id)) by.set(id,[])
    by.get(id).push(sim)
  }
  const scored=Array.from(by,([id,x])=>{
    const m=Math.max(...x)
    return [id,m,x.filter(s=>s===m).length,x.length]
  })
  scored.sort((a,b)=>b[1]-a[1]||b[2]-a[2]||b[3]-a[3]||a[0]-b[0])
  return [...scored.map(a=>a[0]),...range(8).filter(i=>!by.has(i))].slice(0,8)
}
const cache=new Map()
function solver(phase,f,n) {
  const name=[phase,f,n].join('/')
  if(cache.has(name)) return cache.get(name)
  const [demos,inputs]=panels[phase][f][n],limit=phase==='repeat'?40:30,d=describe(demos)
  const memo=new Map([[-1,inputs]])
  function search(available) {
    let k=0
    for(const id of (available?rank(available,d):range(8))) {
      k++
      if(!memo.has(id)) {
        const fit=demos.every(([x,y])=>run(x,id,limit)===y)
        const ys=fit?inputs.map(x=>run(x,id,limit)):null
        memo.set(id,ys&&!ys.includes(null)?ys:null)
      }
      if(memo.get(id)) return id+'/'+k
    }
    return '-1/8'
  }
  const sol={search,answer:a=>memo.get(Number(a.split('/')[0])).join(';')}
  cache.set(name,sol)
  return sol
}
const actions=csv('actions'),del=csv('deletions')
for(const row of [...actions,...del]) {
  const {phase,family:f,episode:n}=row
  const {search}=solver(phase,f,n)
  const local=bank.filter(c=>c[1]===Number(row.receiver??row.node))
  assert.equal(row.P8??row.P,search(local))
  assert.equal(row.S8??row.S,search(bank))
  if(row.static) {
    assert.equal(row.static,search())
    assert.equal(row.central,row.S8)
    assert.equal(row.provisional,search(cards))
  } else {
    assert.equal(row.Pminus,search(local.filter(c=>c[0]!==f)))
    assert.equal(row.Sminus,search(bank.filter(c=>c[0]!==f)))
    const others=bank.some(c=>c[0]===f)?bank.filter(c=>c[0]!==f).map(a=>search(bank.filter(c=>a!==c))):[row.S]
    assert.equal(row.other,others.join(';'))
  }
}
console.log('Independently ran sent programs, checked 8-program prefixes and matched deletions before reading labels.')
const labels={...gz('labels'),natural:gz('keys')}, summary=json('summary'),rem=json('removals')
function diff(row,a,b,fee) {
  const {phase,family:f,episode:n}=row
  const {answer}=solver(phase,f,n)
  const y=labels[phase][f][n].join(';')
  const x=answer(a),z=answer(b)
  const A=Number(x===y),B=Number(z===y),change=Number(x!==z)
  const gain=Math.max(A-B,0),loss=Math.max(B-A,0)
  return {A,B,gain,loss,change,V:1000*gain-1500*loss-10*change-Number(a.split('/')[1])+Number(b.split('/')[1])-fee}
}
for(const phase of ['repeat','transfer']) {
  const rows=actions.filter(r=>r.phase===phase),out=summary[phase]
  const totals={A:0,B:0,gain:0,loss:0,change:0,V:0}
  const grouped=new Map()
  for(const r of rows) {
    const measures=diff(r,r.S8,r.P8,1)
    for(const k of Object.keys(totals)) totals[k]+=measures[k]
    grouped.set(r.family,(grouped.get(r.family)??0)+measures.V)
  }
  const ref=out.pairs['S8-P8']
  for(const k of ['gain','loss','change']) assert.equal(totals[k],ref[k])
  close(totals.V/rows.length,ref.V)
  close(100*totals.A/rows.length,out.arms.S8.accuracy)
  close(100*totals.B/rows.length,out.arms.P8.accuracy)
  assert.equal(grouped.size,400)
  for(const row of csv('paired').filter(r=>r.phase===phase)) assert.equal(grouped.get(row.family),+row['S8-P8_units'])
}
for(const phase of ['repeat','natural']) {
  const rows=del.filter(r=>r.phase===phase)
  for(const [name,a,b,fee] of [['all','S','P',1],['minus','Sminus','Pminus',1],['matched','other','Sminus',0]]) {
    let v=0,delta=0
    for(const r of rows) {
      const subs=r[a].split(';')
      for(const act of subs) {
        const z=diff(r,act,r[b],fee)
        v+=z.V/subs.length
        delta+=(z.A-z.B)/subs.length
      }
    }
    const x=rem[phase].overall.contrasts[name]
    close(v/rows.length,x.V)
    close(100*delta/rows.length,x.deltaPP)
  }
}
console.log('Matched both primary contrasts, 800 per-unit utility totals and six deletion study contrasts.')
