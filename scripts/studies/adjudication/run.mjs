import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {prepareGuardedAdjudication} from '../../../dist/client.js'

const file=name=>new URL(name,import.meta.url)
const read=name=>readFileSync(file(name),'utf8').replaceAll('\r\n','\n')
const id=i=>'sha256:'+String(i).padStart(64,'0')
// A new isolated instance per anonymous pattern. No ID carries report content.
const tag={scope:id(1),revision:id(2),item:id(3)}
const owner=id(4), peer=id(5)
const alphabet='0123456789ABC'
const encode=slot=>slot===null?'-':alphabet[slot]
const common=[0,1,2,3], weak=[4,5,6,7], pool=[...common,...weak], big=[...common,8,9,10,11]
const twice=i=>encode(i).repeat(2)
function decide(pattern){
  const v=[...pattern].map(x=>alphabet.indexOf(x))
  function vote(indices,factor=1){
    const scores=Array(13).fill(0)
    for(const i of indices) if(v[i]) scores[v[i]]+=i<4?factor:1
    const best=Math.max(...scores)
    return best?indices.find(i=>scores[v[i]]===best):null
  }
  const h=vote(common),s=vote(weak)
  function call(detail){
    let reads=0
    const execute=prepareGuardedAdjudication({...tag,owner,peer,detail})
    const r=execute({...tag,kind:'ballot',source:owner,votes:v.slice(0,4)},()=>tag,(source,kind)=>{
      assert.equal(source,peer)
      assert.equal(kind,detail)
      reads++
      return kind==='ballot'?{...tag,source,kind,votes:v.slice(4,8)}:
        {...tag,source,kind,answer:s===null?0:v[s],slot:s===null?0:s-4}
    })
    assert.equal(reads,r.reason==='unique'?0:1)
    assert.equal(r.readSlots,reads*(detail==='ballot'?4:1))
    assert.equal(r.changed,r.position!==h)
    return r
  }
  const q=call('ballot'),t=call('summary')
  assert.equal(q.reason,t.reason)
  assert.equal(q.position,vote(pool,5))
  const a=encode(vote([0,1,6,7]))+encode(vote([2,3,4,5]))
  return [pattern,q.reason,encode(h)+encode(s),twice(h),a,twice(q.position),twice(t.position),
    twice(vote(pool)),twice(vote(pool,5)),twice(vote(big))].join(',')
}

const [header,...rows]=read('patterns.csv').trimEnd().split('\n')
assert.equal(header,'item,pattern,count')
const roster=JSON.parse(read('roster.json')).retained
const n=new Map(roster.map(i=>[String(i),0]))
const patterns=new Set(), seen=new Set()
for(const row of rows){
  const [i,s,k]=row.split(',')
  assert(n.has(i)&&/^[0-9ABC]{12}$/.test(s)&&/^[1-9]\d*$/.test(k))
  const fresh=[...new Set(s.replaceAll('0',''))].join('')
  assert.equal(fresh,alphabet.slice(1,1+fresh.length))
  assert(!seen.has(i+'/'+s))
  seen.add(i+'/'+s)
  patterns.add(s)
  n.set(i,n.get(i)+Number(k))
}
assert(n.size>0&&n.size===roster.length&&[...n.values()].every(k=>k===1250))
const out=['pattern,reason,P,H,A,Q,T,U,W,G',...[...patterns].sort().map(decide)].join('\n')+'\n'
if(process.argv.includes('--check')) assert.equal(read('choices.csv'),out,'changed adjudication')
else writeFileSync(file('choices.csv'),out)
console.log(n.size,'questions,',patterns.size,'signatures verified without grades')
