// Exact durations enter this scorer only after public decision commitment.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {prepareScheduleAudit} from '../../../dist/client.js'
import {generate} from '../dispatching/planner.mjs'

const load=k=>JSON.parse(readFileSync(join(process.argv[2],k+'.json')))
const shops=load('shops').slice(82),forest=load('forest'),actual=load('actual')
let n=0
for(const [j,s] of load('exact').entries()){
  const audit=prepareScheduleAudit({routes:s.routes,times:s.times})
  assert.equal(shops[j].name,s.name)
  for(const [r,tree] of forest[j].trees.entries()){
    function check(i,order){
      const t=audit.verify({scope:audit.scope,source:r,attempt:i,order}).makespan
      assert.equal(t,actual[j][r][i])
      n++
      for(let k=2;k<tree[i].length;k+=8){
        const a=tree[i][k], p=tree[i][k+1]
        const changed=order.slice()
        changed[a]=order[a].slice()
        changed[a][p]=order[a][p+1]
        changed[a][p+1]=order[a][p]
        check(2*i+(k-2)/8,changed)
      }
    }
    check(1,generate(shops[j],r,0))
  }
}
console.log('Independently checked',n,'exact draft costs')
