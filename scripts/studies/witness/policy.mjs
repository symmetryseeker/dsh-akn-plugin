// File overlap is an offline relevance signal, not an authorization or execution check.
export const scopes=['private','shared']
export const schedules=['next','lag21','frozen']
export const cutoff=(t,mode)=>mode==='frozen'?99:t-(mode==='lag21'?21:1)

function ordering(row,history){
  const candidates=[]
  for(const [j,c] of row.edges)if(j<history.length){
    candidates.push({j,c,den:row.size+history[j].size-c})
  }
  return candidates.sort((a,b)=>b.c*a.den-a.c*b.den||b.j-a.j).map(x=>x.j)
}
function choose(available,history,n){
  for(const j of available){
    const old=history[j]
    const files=n===null?old.accepted.flat():old.accepted[n]
    if(!files.length)continue
    const votes=new Map()
    for(const file of files)votes.set(file,(votes.get(file)??0)+1)
    const best=[...votes].sort(([a,x],[b,y])=>y-x||a-b)[0][0]
    return [j,best]
  }
  return [-1,-1]
}

export function recommend(row,history){
  const ranked=ordering(row,history)
  return {shared:choose(ranked,history,null),
    private:Array.from({length:4},(_,n)=>choose(ranked,history,n))}
}
export function decide([from,file],exists,own,readPeer){
  if(from===-1)return {from,file,base:-1,query:0,swap:0,checks:0}
  if(!exists(file))return {from,file,base:0,query:0,swap:0,checks:1}
  const query=Number(own.length>0&&!own.includes(file))
  const swap=query?Number(readPeer().includes(file)):0
  return {from,file,base:1,query,swap,checks:2+query}
}
