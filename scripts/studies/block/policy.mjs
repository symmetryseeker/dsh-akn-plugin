import {prepareBlockMemory} from '../../../dist/client.js'

export const nodes=[0,1,2,3]
export const scope='aen100/block/v1'

export function fit(cards){
  return nodes.map(r=>{
    const personal=prepareBlockMemory(scope,cards.map(group=>group[r]))
    const mixed=prepareBlockMemory(scope,cards.map((group,i)=>group[(r+i)%4]))
    return ({task,features})=>{
      const query={scope,task,features}
      const d=mixed.select(query,'terminal')
      const p=personal.select(query,'terminal')
      const f=mixed.select(query,'fixed')
      const c=mixed.select(query,'early')
      return {indices:[d.index,p.index,f.index,c.index,0,13,26,27],
        mixed:d.evidence.map(x=>x.rank),personal:p.evidence.map(x=>x.rank)}
    }
  })
}
