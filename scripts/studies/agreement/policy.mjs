// Equivalence identifiers are valid only inside a task. No text, solution
// flags or test names are accepted by this selector.
export const nodes=['OH','AC','AG','SG']
export const arms28=['local','blind','files','functions','regions','edits','oneReviewer','matched']
export const arms29=['local','current','private','shared']
export const schedules=['next','lag21','frozen']

export function propose(evidence,receiver,depth=4,reviewers=[receiver^2,receiver^3]){
  const peer=receiver^1
  const ready=[receiver,peer,...reviewers].every(n=>evidence[n][0]!==0)
  function rank(n){
    if(ready)for(let level=depth;level>0;level--){
      const id=evidence[n][level-1]
      if(id&&reviewers.some(k=>evidence[k][level-1]===id))return level
    }
    return 0
  }
  const own=rank(receiver),other=rank(peer)
  return {ready,own,other,switch:Number(other>own)}
}

export function evidenceOnly(data){
  return data.map(row=>nodes.map((_,i)=>{
    const options=[1,2,3,4].map(level=>propose(row,i,level))
    const [files,functions,regions,edits]=options.map(x=>x.switch)
    const oneReviewer=[i^2,i^3].reduce((s,j)=>s+propose(row,i,4,[j]).switch/2,0)
    return {files,functions,regions,edits,oneReviewer,...options[3]}
  }))
}

export function utility2(outcome,n){
  return outcome[n]===outcome[n^1]?0:outcome[n]?-3:2
}

// Simulated full feedback for all previously proposed changes, including
// proposals not adopted. Add a past task only when the lag allows it.
export function transfer(decisions,truth,schedule){
  if(!schedules.includes(schedule))throw new TypeError('Unknown schedule')
  const memory=nodes.map(()=>[0,0,0,0,0])
  let delivered=0
  return decisions.map((row,t)=>{
    if(t<50)return null
    const end=schedule==='frozen'?50:schedule==='lag21'?Math.max(0,t-20):t
    while(delivered<end){
      const past=decisions[delivered],label=truth[delivered]
      for(const [n,p] of past.entries())if(p.switch)
        memory[n][p.other]+=utility2(label,n)
      delivered++
    }
    return row.map((p,i)=>{
      const personal=memory[i][p.other]
      const borrowed=memory[i^2][p.other]+memory[i^3][p.other]
      return {personal,borrowed,current:p.switch,private:Number(p.switch&&personal>0),
        shared:Number(p.switch&&personal+borrowed>0)}
    })
  })
}
