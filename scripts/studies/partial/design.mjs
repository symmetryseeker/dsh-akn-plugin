// The environment constructs and masks probe labels. Decision code receives
// partial probe objects only. Test labels are opened by the scorer, not the router.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {hash} from '../science/design.mjs'
import {load,sequence} from '../drift/policy.mjs'
import {probeUtilityBounds} from '../../../packages/client/src/window.ts'

export const names=['local','gated','weighted','coarse','bounded']
export const settings=['full','randomHalf','positiveHalf']
export const modes=['clean','fixed','rotate']
const nodes=[0,1,2,3]
export const windowPrice=1.5
export function inputs(){
  const past=load('bank')
  const csv=readFileSync(new URL('targets.csv',import.meta.url),'utf8').replaceAll('\r\n','\n')
  assert.equal(hash(csv),'da34f4c54bb43d3c8388cac9baab0b5987c3391d3f2f084a97cb3cf229158e68')
  const ids=new Set()
  const tasks=past.map(p=>({probe:p.probe.map(({query,gold})=>({
    who:query.n,neighbors:query.hits.map(x=>x[0]),gold
  })),test:[]}))
  for(const line of csv.trim().split('\n').slice(1)){
    const [epoch,id,n,gold,...hits]=line.split(',')
    assert.ok(!ids.has(id)&&hits.length===12)
    ids.add(id)
    const neighbors=nodes.map(j=>{
      const [key,w,y]=hits.slice(3*j,3*j+3)
      return key==='-1'?null:{key,w:+w,y:+y}
    })
    tasks[+epoch].test.push({gold:+gold,who:+n,neighbors})
  }
  assert.equal(ids.size,3072)
  for(const {test,probe} of tasks)for(const n of nodes){
    assert.equal(probe.filter(row=>row.who===n).length,8)
    assert.equal(test.filter(row=>row.who===n).length,48)
  }
  return {tasks,past}
}

export function environment(tasks,mode,seed){
  const noisy=new Map()
  function substitute(hit){
    if(!noisy.has(hit.key)){
      const h=sequence('bank','noise/'+seed+'/'+hit.key)
      const use=parseInt(h.slice(0,8),16)<.6*2**32
      noisy.set(hit.key,use?(hit.y+1+parseInt(h.slice(8,16),16)%76)%77:hit.y)
    }
    return noisy.get(hit.key)
  }
  return tasks.map(({probe,test},t)=>{
    const start=mode==='fixed'?0:Math.floor(t/4)
    function predict({who,neighbors}){
      const x=neighbors[who],own=x?.y??null
      return neighbors.map((y,i)=>{
        if(who===i||!y||x&&(x.w>y.w||x.w===y.w&&x.key<y.key))return own
        return mode!=='clean'&&(i===start||i===(start+1)%4)?substitute(y):y.y
      })
    }
    return nodes.map(n=>{
      const examples=probe.filter(x=>x.who===n).map((q,k)=>{
        const prediction=predict(q)
        const own=prediction[n]
        const bias=prediction.reduce((s,y)=>s+Number(y===q.gold)-Number(own===q.gold),0)
        return {prediction,gold:q.gold,bias,tie:hash(['aen17/mask',seed,t,n,k].join('/'))}
      })
      const targets=test.filter(x=>x.who===n).map(q=>({prediction:predict(q),gold:q.gold}))
      return {examples,targets}
    })
  })
}

export function mask(examples,n,setting){
  assert.ok(settings.includes(setting))
  const sorted=[...examples].sort((a,b)=>(setting==='positiveHalf'?b.bias-a.bias:0)||
    (a.tie<b.tie?-1:a.tie>b.tie?1:0))
  const visible=new Set(sorted.slice(0,setting==='full'?8:4))
  return nodes.map(j=>examples.map(q=>({
    own:q.prediction[n],assisted:q.prediction[j],label:visible.has(q)?q.gold:null,
  })))
}

// At query epoch t only use probes from t-d and t-d-1, never current labels.
export function choose(n,visible,t,delay){
  assert.ok(delay===1||delay===3)
  const end=Math.max(0,t-delay+1)
  const periods=visible.slice(Math.max(0,end-2),end)
  const scores=nodes.map(j=>probeUtilityBounds(periods.flatMap(block=>block[n][j]),windowPrice))
  const pick=fn=>{
    let best=null,net=0
    for(const j of nodes)if(j!==n&&fn(scores[j])>net){net=fn(scores[j]);best=j}
    return best
  }
  return {scores,edges:[null,
    pick(x=>x.gains-x.losses),
    pick(x=>x.observed),
    pick(x=>x.gains-windowPrice*(x.losses+x.missing)),
    pick(x=>x.lower)]}
}
