// Projected inputs only. No test labels are loaded here.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {portfolioOptions} from '../../../dist/client.js'
import {generate,evaluate} from '../dispatching/planner.mjs'
import {nodes,features,fit,slots} from './policy.mjs'

const root=process.argv[2]
const path=f=>join(root,f+'.json')
const load=f=>JSON.parse(readFileSync(path(f)))
const hash=f=>createHash('sha256').update(readFileSync(path(f))).digest('hex')
const id=c=>4*c.source+c.attempt
const shops=load('shops'), truth=load('history')
assert.equal(truth.length,242)
assert.equal(shops.length,1142)
const plans=[], history=[], choices=[]
const propose=shop=>{
  const orders=nodes.flatMap(r=>nodes.map(q=>generate(shop,r,q)))
  plans.push(orders)
  return evaluate(shop,orders)
}

for(const [i,times] of truth.entries()){
  const shop=shops[i], {routes}=shop, {review}=propose(shop)
  const actual=evaluate({routes,times},plans[i]).receipts
  const machine=Array(routes[0].length).fill(0)
  const jobs=times.map((row,j)=>row.reduce((total,d,k)=>{machine[routes[j][k]]+=d;return total+d},0))
  const bound=Math.max(...machine,...jobs)
  const loss=nodes.map(r=>portfolioOptions(r).map(s=>{
    const sum=nodes.reduce((z,q)=>z+actual[id(review(r,slots(s,q)).selected)].makespan,0)
    return Math.floor((1e6*sum+2*bound)/(4*bound))
  }))
  history.push({...features(shop),loss})
}
const {decide,fixed,leader}=fit(history)
for(const shop of shops.slice(242)){
  const task=features(shop), {context,size}=decide(task)
  const {review,receipts,privateChoice}=propose(shop)
  const rows=nodes.flatMap(r=>nodes.map(q=>{
    const choose=s=>id(review(r,slots(s,q)).selected)
    return [choose(context[r]),choose('0123'),choose(fixed[r]),choose(size[r]),
      privateChoice[leader],privateChoice[r]]
  }))
  choices.push({...task,context,size,forecast:receipts.map(c=>c.makespan),rows})
}
for(const [name,data] of [['plans',plans],['calibration',history],['choices',choices]])
  writeFileSync(path(name),JSON.stringify(data)+'\n')
const lock={leader,fixed,...Object.fromEntries(
  ['shops','history','plans','calibration','choices'].map(f=>[f,hash(f)]))}
const dest=new URL('lock.json',import.meta.url)
if(process.argv[3]==='--freeze') writeFileSync(dest,JSON.stringify(lock,null,2)+'\n',{flag:'wx'})
else assert.deepEqual(lock,JSON.parse(readFileSync(dest)))
console.log(lock)
