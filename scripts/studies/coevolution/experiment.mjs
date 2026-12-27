import {models,grade,hash,runs,generations} from './benchmark.mjs'
import {arms,author,feedback,revise,solve,gate,initial,allowed} from './policy.mjs'
import assert from 'node:assert/strict'

export function request(model,prompt,kind='solve'){
  if(model.startsWith('qwen3'))prompt+='\n/no_think'
  return {id:hash([model,prompt,kind]),model,prompt,kind}
}

// A single deterministic driver for live sessions and network-free verification.
export async function experiment(sets,io){
  const states=[]
  for(let r=0;r<runs;r++)for(const [i] of sets.entries())for(const [m,model] of models.entries())
    for(const arm of arms)states.push({r,i,m,model,arm,tip:initial,history:[]})
  const solveSet=(s,items,advice)=>items.map(t=>request(s.model,solve(t,advice)))
  const scoreSet=(s,items,advice)=>solveSet(s,items,advice).map(({id},j)=>grade(items[j],io.get(id)))
  for(let g=0;g<generations;g++){
    const jobs=states.map(s=>({s,...sets[s.i].train[s.r][g]}))
    await io.batch('practice'+g,jobs.flatMap(({s,practice})=>solveSet(s,practice,s.tip)))
    for(const j of jobs){
      const {s,practice}=j
      j.feedback=feedback(practice,solveSet(s,practice,s.tip).map(x=>io.get(x.id)))
      j.donor=author(s.m,s.r,g,s.arm)
      j.proposal=request(j.donor,revise(s.i,s.tip,j.feedback),'write')
    }
    await io.batch('revision'+g,jobs.map(j=>j.proposal))
    await io.transfer(jobs.map(({proposal,s})=>({id:proposal.id,i:s.i,tip:io.get(proposal.id)})).filter(x=>allowed(x.tip)))
    for(const j of jobs){
      const id=j.proposal.id
      j.tip=allowed(io.get(id))?io.receive(id):j.s.tip
    }
    await io.batch('validation'+g,jobs.flatMap(({s,validation,tip})=>
      [s.tip,tip].flatMap(note=>solveSet(s,validation,note))))
    for(const {s,proposal,donor,tip,feedback,validation} of jobs){
      const result=gate(scoreSet(s,validation,s.tip),scoreSet(s,validation,tip))
      s.history.push({g:g+1,donor,proposal:proposal.id,eligible:allowed(io.get(proposal.id)),feedback,
        prior:s.tip,candidate:tip,...result,selected:result.accept?tip:s.tip})
      if(result.accept)s.tip=tip
    }
    io.progress('generation '+(g+1)+' accepted '+states.filter(s=>s.history[g].accept).length+'/'+states.length)
  }
  io.lock(states)
  // A final ungated proposal is a diagnostic, never a fallback chosen after seeing test scores.
  const panels=states.flatMap(s=>[
    ...s.history.map(h=>({s,checkpoint:s.arm+h.g,tip:h.selected})),
    {s,checkpoint:s.arm+'raw',tip:s.history.at(-1).candidate},
    ...(s.arm==='S'?[{s,checkpoint:'F',tip:initial}]:[])
  ])
  await io.batch('test',panels.flatMap(({s,tip})=>solveSet(s,sets[s.i].test,tip)))
  const rows=[]
  for(const {s,checkpoint,tip} of panels){
    const items=sets[s.i].test
    for(const [j,{id}] of solveSet(s,items,tip).entries()){
      const x=grade(items[j],io.get(id))
      if(x.faithful)assert.ok(x.ok)
      rows.push({r:s.r,i:s.i,model:s.model,checkpoint,item:items[j].key,id,advice:hash(tip),
        match:x.mode===tip.slice(0,1)&&tip!==initial,...x})
    }
  }
  return {rows,states}
}
