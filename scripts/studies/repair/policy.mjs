import {prepareRepairMemory} from '../../../dist/client.js'

export const sources=[0,1,2,3]
export const scope='aen99/boundary/v1'

// Restrict the decision interface to the current node and verified children.
// The cached tree is shared solely for deterministic replay.
export function policies(history){
  const build=(r,mixed)=>prepareRepairMemory(scope,history.flatMap((h,rank)=>
    h.cards.map(group=>group[mixed?(r+rank)%4:r])))
  return sources.map(r=>{
    const personal=build(r,false), mixed=build(r,true)
    return (task,tree)=>['D','P','F','A','G'].map(arm=>{
      let here=1, best=1, checks=0, reads=0, peers=0
      const path=[]
      for(let step=0;step<(arm==='G'?3:6);step++){
        const [,,...moves]=tree[here]
        if(!moves.length) break
        let choice=0
        if(moves.length===16){
          if(arm==='G'){
            checks++
            choice=Number(tree[here*2+1][0]<tree[here*2][0])
          } else if(arm!=='A'){
            const features=[...moves.slice(2,8),...moves.slice(10)]
            const memory=arm==='P'?personal:mixed
            const {option,evidence}=memory.suggest({scope,task,step,features},arm==='F'?'fixed':'matched')
            choice=option
            reads+=evidence.length
            peers+=evidence.filter(e=>e.source!==r).length
          }
        }
        checks++
        path.push(choice)
        here=here*2+choice
        if(tree[here][0]<tree[best][0]) best=here
      }
      return {path:path.join(''),best,checks,reads,peers}
    })
  })
}
