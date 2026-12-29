// Independent routing and scoring from the published prediction ledger.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
const raw=k=>readFileSync(new URL(k,import.meta.url))
const hash=x=>createHash('sha256').update(x).digest('hex')
const get=k=>JSON.parse(k.endsWith('.gz')?gunzipSync(raw(k)):raw(k))
for(const [k,v] of Object.entries(get('lock.json')))assert.equal(hash(raw(k)),v)
const blind=process.argv.includes('--blind')
const routes=get('decisions.gz'),pred=get('pred.gz')
const truth=blind?null:get('labels.gz')
if(!blind)assert.equal(hash(JSON.stringify(truth)),get('inputs.json').hashes['truth.json'])
const arms=[...'PTSGVRMH']
const empty=()=>Object.fromEntries(arms.map(k=>[k,0]))
const sum=x=>x.reduce((s,y)=>s+y,0)
const list=(n,f)=>Array.from({length:n},(_,j)=>f(j))
const scores=[],testKeys=['G-H','G-T','G-S','G-V','G-R','away','home','M-T']
const fields=['correct','fixes','harms','changes','peers']
let divergent=0,blocks=0
for(let i=0;i<30;i++){
  const value=empty(),metrics=Object.fromEntries(fields.map(k=>[k,empty()]))
  const algorithms=list(4,empty),source={home:0,away:0},picks=[0,0,0]
  let touched=false
  for(let j=0;j<8;j++){
    const {d,P,choice}=routes[i][j],{T,S}=pred[i][j]
    const a=d.slice(0,62),b=d.slice(62)
    assert.equal(a.length,62)
    assert.equal(b.length,62)
    const G=Number(sum(b)>sum(a))
    const V=Number(sum(a.map(x=>sum(b.map(y=>Math.sign(y-x)))))>0)
    const mixed=t=>Math.floor(t/62)^Number(t%62>=31)
    const M=Number(sum(d.map((x,t)=>mixed(t)?x:-x))>0)
    assert.deepEqual({G,V,M},choice)
    if(G!==V){divergent++;touched=true}
    if(blind)continue
    const {flip,targets}=truth[i],y=targets.flat(),r=Math.floor(j/4)
    const home=r===flip?0:1
    picks[0]+=Number(G!==home)
    picks[1]+=Number(V!==home)
    const price=(t,key)=>{
      const first=P[t],next={T,S,P}[key][t]
      const cost=key==='S'?1:0
      return (first===next?0:next===y[t]?990:first===y[t]?-1510:-10)-cost
    }
    const gap=list(124,t=>price(t,'S')-price(t,'T'))
    const oracle=sum(gap)>0?'S':'T'
    picks[2]+=Number(oracle==='S')
    for(let t=0;t<124;t++){
      const row=t<62?0:1
      source[row===home?'home':'away']+=4*gap[t]
      const paths={P:'P',T:'T',S:'S',G:row===G?'S':'T',V:row===V?'S':'T',
                   M:mixed(t)===M?'S':'T',H:oracle,R:'TS'}
      for(const [k,path] of Object.entries(paths))for(const key of path){
        const w=2/path.length
        const z={T,S,P}[key][t],p=P[t]
        const v=w*price(t,key)
        value[k]+=v
        algorithms[j%4][k]+=v
        if(z===y[t])metrics.correct[k]+=w
        if(z!==p){
          metrics.changes[k]+=w
          if(z===y[t])metrics.fixes[k]+=w
          if(p===y[t])metrics.harms[k]+=w
        }
        if(key==='S')metrics.peers[k]+=w
      }
    }
  }
  if(touched)blocks++
  scores.push({value,metrics,algorithms,source,picks})
}
console.log('Verified all G/V/M choices. G vs V differs on',divergent,'decisions in',blocks,'pairs')
if(blind)process.exit(0)
const results=get('results.json')
assert.deepEqual(scores,results.pools)
const tests={}
for(const k of testKeys){
  const x=scores.map(({value:v,source:s})=>s[k]??(v[k[0]]-v[k[2]]))
  const above10=x.filter(z=>z>19840).length
  const coeff=[1]
  for(let j=1;j<=30;j++)coeff.push(coeff[j-1]*(31-j)/j)
  tests[k]={mean:sum(x)/(30*1984),positive:x.filter(v=>v>0).length,
            negative:x.filter(v=>v<0).length,above10,p:sum(coeff.slice(above10))/2**30,
            minLeaveOne:(sum(x)-Math.max(...x))/(29*1984)}
}
for(const family of [['G-H'],testKeys.slice(1)]){
  let prev=0
  for(const [j,k] of family.sort((a,b)=>tests[a].p-tests[b].p).entries()){
    const t=tests[k]
    t.adjusted=prev=Math.min(1,Math.max(prev,(family.length-j)*t.p))
    t.met=prev<=.05&&t.mean>10&&t.minLeaveOne>0
    const {interval,...ref}=results.tests[k]
    assert.deepEqual(t,ref)
  }
}
console.log('Matched all weighted tallies, source contrasts, paired tests and multiplicity decisions')
