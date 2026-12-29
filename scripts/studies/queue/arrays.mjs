// Public arrays only. Never load evaluation classes here.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
export const input=JSON.parse(readFileSync(new URL('inputs.json',import.meta.url)))
export const list=(n,f)=>Array.from({length:n},(_,j)=>f(j))
export const sum=a=>a.reduce((s,v)=>s+v,0)
export function load(name,key) {
  const spec=input.meta[name],raw=readFileSync('.work/study57/'+name+'.'+key)
  assert.equal(createHash('sha256').update(raw).digest('hex'),spec.hashes[key])
  if(key==='y')return Array.from(raw)
  return list(raw.length/(2*spec.cols),i=>list(spec.cols,j=>raw.readInt16LE(2*(i*spec.cols+j))))
}
export function metric(x,y,kind=0){
  let t=0
  for(let j=0;j<x.length;j++){
    const d=x[j]-y[j]
    t+=kind===2?-x[j]*y[j]:kind===1?Math.abs(d):d*d
  }
  return t
}
export const peers=list(54,j=>42+30*Math.floor(j/18)+j%18)
export const now=list(36,j=>6+Math.floor(j/12)*18+j%12)
export function sender(name) {
  const x=load(name,'x'),y=load(name,'y')
  return list(48,i=>list(3,s=>list(18,l=>{
    const offset=120*i+30*(s+1),j=offset+12+l
    const costs=list(12,k=>metric(x[j],x[offset+k],s))
    return [y[offset+costs.indexOf(Math.min(...costs))],y[j]]
  })))
}
