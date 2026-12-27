import { build as archive } from '../hard/archive.mjs'
import { build as releases } from '../hard/releases.mjs'
import { build as reserve } from '../hard/reserve.mjs'
import { build as ledger } from '../hard/ledger.mjs'
import { build as dispatch } from '../hard/dispatch.mjs'
import { build as trace } from '../hard/trace.mjs'
import { hint } from '../hard/candidate.mjs'
import { planReadOnlyInspection } from '../../../dist/client.js'
import { hash,grade } from '../hard/protocol.mjs'
import { readFileSync,existsSync } from 'node:fs'
import { join } from 'node:path'

const builders = {archive,releases,reserve,ledger,dispatch,trace}
export const types = Object.keys(builders)
export const primary = ['archive','releases']
export const generic = hint(archive(81),planReadOnlyInspection)
export function make(type,seed) {
  const {task,files,family,query,expected} = builders[type](seed)
  return {id:type+'-'+seed,type,seed,task,files,family,query,expected}
}
export function training(type,seed) {
  const item = make(type,seed)
  item.task += '\n本次为带复盘的训练。仍然只输出一个 JSON。在上述全部答案字段的同一层末尾额外加两个字符串字段。lesson 是你本次实际使用的可迁移方法和关键易错点（中文约一百字），avoid 是不适用条件或核查边界（中文约三十字）。这两项以第一人称描述方法，不含本题答案、具体数字、文件名、路径、代码、命令、账号或标识。'
  return item
}
export function assessTraining(item,answer) {
  if (!answer || typeof answer!=='object' || Array.isArray(answer)) return false
  const {lesson,avoid,...fields}=answer
  return grade(item.expected,fields).pass && [lesson,avoid].every(s=>typeof s==='string' && s.trim().length>0)
}
export function view(card,route) {
  const context = JSON.stringify(card ? [generic,card] : [generic])
  return {context,route,contextHash:hash(context),contextBytes:Buffer.byteLength(context),lookupMs:0,
    sections:card?['card','recipe']:[]}
}
export function rows(folder,name) {
  const path = join(folder,name+'.jsonl')
  return existsSync(path) ? readFileSync(path,'utf8').trim().split('\n').filter(Boolean).map(s=>JSON.parse(s)) : []
}

export const boundary = 'stopConditions / knownFailureModes / outOfScopeUses'
export function panels(cards) {
  const jobs = []
  for (const type of types) {
    const focus = primary.includes(type)
    const card = cards[type]
    const controls = {G:view(null,'generic'),P:view(card,card?'private':'miss')}
    if (focus) {
      const method = card && {...card,
        strategy:'我先把任务拆为输入、规则和输出，核对各项的含义与适用范围，按处理顺序分步计算。在每一步保留必要的中间状态，检查遗漏、重复和边界条件。最后我从不同角度核算结果是否一致，逐字段核对类型、顺序和返回格式。',
        [boundary]:['我在规则不全或无法验证必需输入时会说明不足，不猜测缺失结果。']}
      controls.M = view(method,method?'method':'miss')
    }
    for (let i=0;i<(focus?16:8);i++) {
      const item = make(type,85+i)
      const arms = Object.keys(controls)
      // Balance both treatment order and position within every task family.
      const offset = (i + types.indexOf(type)) % arms.length
      const order = arms.map((_,j)=>arms[(offset+j)%arms.length])
      jobs.push({item,order,controls})
    }
  }
  return jobs.sort((a,b)=>hash(['aen-private-01',a.item.id]).localeCompare(hash(['aen-private-01',b.item.id])))
}
export function protocolHash() {
  return hash(['../hard/agent','../hard/protocol','../live/protocol','common','trial'].map(n=>
    readFileSync(new URL(n+'.mjs',import.meta.url),'utf8')))
}
