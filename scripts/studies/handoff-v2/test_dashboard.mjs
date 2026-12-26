// Offline interaction smoke test, independent of network and browser availability.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
const root=new URL('../../../.work/study02/',import.meta.url)
const html=readFileSync(new URL('dashboard.html',root),'utf8')
class Element{
  children=[];style={}
  append(...xs){this.children.push(...xs)}
  replaceChildren(){this.children=[]}
  setAttribute(k,v){this[k]=v}
  add(o){this.append(o)}
}
const elems=Object.fromEntries([...html.matchAll(/ id="([a-z]+)"/g)].map(m=>[m[1],new Element()]))
const document={getElementById:id=>elems[id],createElement:()=>new Element()}
const Option=class {constructor(text,value){this.value=value;this.text=text}}
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1]
runInNewContext(script,{document,Option},{timeout:3500})
assert.equal(elems.nav.children.length,3)
const labels={'仅原文':'V','仅摘要':'S','原文加摘要':'P'}
const allRatings=new Map()
for(const f of ['ratings.csv','check/ratings.csv']){
  const [fields,...rows]=readFileSync(new URL(f,root),'utf8').trim().split(/\r?\n/).map(s=>s.split(','))
  for(const r of rows){
    assert.equal(r.length,fields.length)
    const d=Object.fromEntries(fields.map((k,i)=>[k,r[i]]))
    allRatings.set(d.id,d)
  }
}
let count=0,total=0
for(const tab of elems.nav.children){
  tab.onclick()
  assert.equal(tab['aria-pressed'],'true')
  assert.equal(elems.cards.children.length,3)
  assert.ok(!elems.finding.textContent.includes('NaN'))
  for(const task of elems.task.children){
    elems.task.value=task.value;elems.task.onchange();count++
    for(const k of ['source','question','gold'])assert.ok(elems[k].textContent)
    for(const m of elems.receiver.children){
      elems.receiver.value=m.value;elems.receiver.onchange()
      for(const row of elems.rows.children){
        const [a,w,r,ok,f1,value]=row.children.map(x=>x.textContent)
        const id=[elems.uid.textContent.split('　')[1],m.value,w==='—'?'-':w,r,labels[a]].join('/')
        const actual=allRatings.get(id)
        assert.ok(actual)
        assert.equal(ok,actual.exact==='1'?'正确':'失败')
        if(f1!=='—')assert.equal(f1,(Number(actual.f1)*100).toFixed(1)+'%')
        assert.ok(value)
        allRatings.delete(id);total++
      }
    }
  }
}
assert.equal(count,134)
assert.equal(total,2550)
assert.equal(allRatings.size,0)
console.log('Verified all 134 questions and 2550 displayed ratings in a simulated DOM.')
