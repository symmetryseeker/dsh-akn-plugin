import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {prepareReciprocalReview} from '../../../dist/client.js'

const path=f=>new URL(f,import.meta.url)
const read=f=>readFileSync(path(f),'utf8').replaceAll('\r\n','\n')
const id=s=>'sha256:'+createHash('sha256').update(s).digest('hex')
const models=[id('8B'),id('70B')]
const scope=id('AEN87/offline'), revision=id('AEN87/exchange/1')
const arms={P:'private',A:'exchange',D:'disagreement',F:'local-ties',C:'preferred-only'}
const [header,...rows]=read('patterns.csv').trimEnd().split('\n')
assert.equal(header,'item,pattern,count')
const roster=JSON.parse(read('roster.json')).retained
const totals=new Map(roster.map(x=>[String(x),0]))
const seen=new Set()
const plans=['pattern,requested,P,A,D,F,C,H']
function select(pattern){
  const tag={scope,revision,item:id('AEN87/pattern/'+pattern)}
  const v=Array.from(pattern,Number)
  const requested=v[0]===0||v[0]!==v[1]
  const choices=[]
  for(const [key,policy] of Object.entries(arms)){
    const reads=[]
    let pair=''
    for(const i of [0,1]){
      const receiver=models[i], peer=models[1-i]
      const decide=prepareReciprocalReview({...tag,receiver,peer,preferred:models[1],policy})
      const final=decide({...tag,source:receiver,first:v.slice(i*4,i*4+2)},requested,()=>tag,source=>{
        reads.push(source)
        const j=models.indexOf(source)
        assert(j>=0)
        return {...tag,source,last:v.slice(4*j+2,4*j+4)}
      })
      assert.equal(final.shared,key!=='P'&&(key!=='D'||requested))
      pair+=String(final.answer)
    }
    assert.deepEqual(new Set(reads),new Set(models))
    choices.push(pair)
  }
  choices.push(choices[0][1].repeat(2))
  return [pattern,Number(requested),...choices].join(',')
}
for(const row of rows){
  const [item,pattern,count]=row.split(',')
  assert(totals.has(item)&&/^[0-8]{8}$/.test(pattern)&&/^[1-9]\d*$/.test(count))
  assert(!seen.has(item+'/'+pattern))
  seen.add(item+'/'+pattern)
  totals.set(item,totals.get(item)+Number(count))
}
assert(totals.size===roster.length&&totals.size>=1&&[...totals.values()].every(n=>n===2500))
const keys=[...new Set(rows.map(r=>r.split(',')[1]))].sort()
for(const pattern of keys) plans.push(select(pattern))
const out=plans.join('\n')+'\n'
if(process.argv.includes('--check')) assert.equal(read('choices.csv'),out,'changed decisions')
else writeFileSync(path('choices.csv'),out)
console.log(totals.size,'question blocks,',keys.length,'distinct anonymous signatures, no labels read')
