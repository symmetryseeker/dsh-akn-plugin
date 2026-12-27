// BBH adapters from AEN study 03. One task per request, no attribution token.
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
export const hash=x=>createHash('sha256').update(typeof x==='string'?x:JSON.stringify(x)).digest('hex')
export const models=['qwen2.5-14B','qwen3-32b','qwen3-8b']
export const seed='aen04-transfer-v1'
export const generations=3, runs=2, panelSize=56
export const names=['navigate','tracking_shuffled_objects_five_objects']
export const pins=['b7944dfd3c81da5c4815bd75b00d6fa3c64140823498e78ed496f4c3d36f7f0d','2063a46a4fb484236ed4310523606543a3e1dd4a4dc34eda65d407910ece25a5']
export function script(t){
 if(t.i===1)return Array.from(t.input.matchAll(/(?:First|Then|Finally), (\w+) and (\w+) /g),x=>x[1][0]+x[2][0])
 return t.input.split('? ')[1].split('\n')[0].split('. ').filter(x=>!x.startsWith('Always')).map(x=>{
   if(x.startsWith('Turn'))return x.split(' ')[1][0].toUpperCase()
   const m=x.match(/Take (\d+) steps?(?: (forward|backward|left|right))?/)
   return (m[2]||'F')[0].toUpperCase()+m[1]
 })
}
export function apply(t,ops){
 if(!ops.length||ops.length>35)return null
 if(t.i===1){
   const v=t.input.split('At the end of the ').at(-1).split(', ')[1][0]
   const orig=[...'ABCDE']
   for(const pair of ops){
     if(!/^[A-E]{2}$/.test(pair)||pair[0]===pair[1])return null
     const [a,b]=Array.from(pair,x=>'ABCDE'.indexOf(x))
     ;[orig[a],orig[b]]=[orig[b],orig[a]]
   }
   return orig['ABCDE'.indexOf(v)]
 }
 let x=0,y=0,heading=0
 for(const k of ops){
   if(/^[LRA]$/.test(k)){heading=(heading+({L:3,R:1,A:2})[k])%4;continue}
   if(!/^[FRBL]\d{1,3}$/.test(k))return null
   const n=Number(k.slice(1)),d=(heading+'FRBL'.indexOf(k[0]))%4
   x+=n*[0,1,0,-1][d];y+=n*[1,0,-1,0][d]
 }
 return x===0&&y===0?'YES':'NO'
}
export function grade(t,txt){
 const answer=t.target.toUpperCase().replace(/[()]/g,'')
 const token=String(txt||'').toUpperCase().trim().replace(/\s+/g,'')
 const parsed=/^([DFR]):([A-Z0-9,]+)$/.exec(token)
 if(!parsed)return {answer,valid:false,ok:false,mode:'?',pred:null,faithful:false}
 const [,mode,value]=parsed,ops=value.split(',')
 if(mode==='R')ops.reverse()
 const pred=mode==='D'?(t.i===1?/^[A-E]$/:/^(YES|NO)$/).test(value)?value:null:apply(t,ops)
 const norm=a=>a.map(x=>t.i?[...x].sort().join(''):x).join(',')
 return {answer,valid:!!pred,ok:answer===pred,mode,pred,faithful:mode!=='D'&&norm(ops)===norm(script(t))}
}

export function split(dir){
 return names.map((name,i)=>{
   const raw=readFileSync(join(dir,name+'.json'),'utf8')
   assert.equal(hash(raw),pins[i])
   const rows=JSON.parse(raw).examples.map((x,j)=>({key:name+'-'+j,i,...x}))
   assert.equal(rows.length,250)
   for(const t of rows){
     const ops=script(t)
     assert.ok(grade(t,'F:'+ops.join(',')).ok)
     assert.ok(grade(t,'R:'+ops.reverse().join(',')).ok)
   }
   // Reserve the previous pilot's complete prefix, including development items.
   const order=s=>(a,b)=>hash(s+a.key).localeCompare(hash(s+b.key))
   const old=rows.sort(order('aen03-bbh-v1')).splice(0,18)
   const signature=t=>script(t).map(x=>i?[...x].sort().join(''):x).join(',')
   const seen=new Set(old.map(signature))
   const pool=rows.sort(order(seed)).filter(t=>{
     const k=signature(t)
     if(seen.has(k))return false
     seen.add(k)
     return true
   })
   const train=Array.from({length:runs},()=>Array.from({length:generations},()=>({
     practice:pool.splice(0,4), validation:pool.splice(0,8)
   })))
   const test=pool.splice(0,panelSize)
   assert.equal(test.length,panelSize)
   return {train,test}
 })
}