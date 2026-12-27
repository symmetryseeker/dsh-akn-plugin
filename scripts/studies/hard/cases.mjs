import { build as ledger } from './ledger.mjs'
import { build as dispatch } from './dispatch.mjs'
import { build as trace } from './trace.mjs'
import { build as reserve } from './reserve.mjs'
import { build as archive } from './archive.mjs'
import { build as releases } from './releases.mjs'
import { config, hash } from './protocol.mjs'

const generators = {ledger,dispatch,trace}
export const singles = Object.keys(generators)
export const combinations = ['ledger-dispatch','ledger-trace','dispatch-trace']
const additional = {reserve,archive,releases}
export const extension = Object.keys(additional)
Object.assign(generators,additional)
const types = [...singles,...combinations,...extension]
export function task(type,index) {
  if (!types.includes(type) || !Number.isInteger(index) || index<1 || index>16) throw Error('Invalid task')
  const seed = index + Math.max(0,1+combinations.indexOf(type))*20
  const parts = type.split('-').map(name=>generators[name](seed))
  const id = type + '-' + seed
  if (parts.length===1) return {id,type,...parts[0],parts}
  const files = {}, expected = {}, instructions = []
  for (const [i,part] of parts.entries()) {
    const key = ['left','right'][i]
    const names = Object.keys(part.files)
    const rename = text=>names.reduce((s,name)=>s.replaceAll(name,key+'_'+name),text)
    for (const [name,value] of Object.entries(part.files)) files[key+'_'+name] = rename(value)
    expected[key] = part.expected
    instructions.push(key+' 子任务。'+rename(part.task))
  }
  return {id,type,files,expected,parts,task:[
    '联合复核两份互相独立的交付。合并成一个 JSON，只有 left 和 right 两个键，值分别为对应子任务完整的答案对象。文件名已加前缀。',
    ...instructions,
  ].join('\n')}
}
export function selected(rows) {
  return types.map(type=>({type, failures:rows.filter(r=>r.type===type && r.status!=='infra_error' && !r.pass).length}))
    .filter(r=>r.failures>=config.minFailures).sort((a,b)=>b.failures-a.failures).slice(0,3).map(r=>r.type)
}
export function batch(phase,types,arms) {
  const count = ['screen','joint','extension'].includes(phase) ? config.screenSize : types.length===1 ? 6 : 4
  const start = phase==='pilot' ? 5 : phase==='holdout' ? 11 : 1
  const tasks = types.flatMap(type=>Array.from({length:count},(_,i)=>task(type,start+i)))
  return tasks.sort((a,b)=>hash([config.seed,a.id]).localeCompare(hash([config.seed,b.id])))
    .map((item,i)=>({item,order:arms.map((_,j)=>arms[(i+j)%arms.length])}))
}
