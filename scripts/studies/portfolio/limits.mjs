// Independent enumeration. Traverse nondecreasing sequences recursively.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const load=f=>JSON.parse(readFileSync(new URL(f+'.json',import.meta.url)))
const choices=load('choices'), {actual}=load('verified')
const limits=load('limits')
const menus=[]
function visit(prefix,minimum){
  if(prefix.length===4) menus.push(prefix)
  else for(let i=minimum;i<4;i++) visit([...prefix,i],i)
}
visit([],0)
assert.equal(menus.length,35)
const sums=[0,0,0,0]
for(const [k,c] of choices.entries()){
  const cost=actual[k], b=cost[c.rows[0][4]]
  const gain=t=>100*(1-t/b)
  for(let r=0;r<4;r++){
    const best=[-Infinity,-Infinity,-Infinity,-Infinity]
    const relaxed=[...best]
    let joint=-Infinity
    for(const menu of menus){
      let total=0
      for(let q=0;q<4;q++){
        let lowest=Infinity, id=-1
        for(let i=0;i<4;i++){
          const source=menu[i], j=4*source+(i+q)%4
          const score=c.forecast[j]*32+16*Number(source!==r)+j
          if(score<lowest){lowest=score;id=j}
        }
        const reward=gain(cost[id])
        total+=reward
        if(menu.includes(r)) best[q]=Math.max(best[q],reward)
        relaxed[q]=Math.max(relaxed[q],reward)
      }
      if(menu.includes(r)) joint=Math.max(joint,total)
    }
    sums[0]+=joint
    sums[1]+=best.reduce((a,b)=>a+b)
    sums[2]+=relaxed.reduce((a,b)=>a+b)
    sums[3]+=4*gain(Math.min(...cost))
  }
}
for(const [i,name] of ['sharedMenu','perRotation','noLocal','allCandidates'].entries()){
  const {lowerTicks,upperTicks,ticksPerPoint}=limits[name]
  const observed=sums[i]/14400
  assert.ok(observed>=lowerTicks/ticksPerPoint-1e-10 && observed<=upperTicks/ticksPerPoint+1e-10)
}
console.log('Verified all four exploratory bounds against 504,000 menu decisions')
