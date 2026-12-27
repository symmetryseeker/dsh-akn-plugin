import assert from 'node:assert/strict'
import { task } from './cases.mjs'
import { hash,config } from './protocol.mjs'

// Render the same neutral hint for every target. No filenames, counts,
// task-specific rules or answer keys are exposed by the inspection plan.
export function hint(item,planner) {
  let guideBytes=0,dataBytes=0
  for (const [file,text] of Object.entries(item.files)) {
    if (file.endsWith('.txt')) guideBytes+=Buffer.byteLength(text)
    else dataBytes+=Buffer.byteLength(text)
  }
  const plan = planner({riskClass:'read_only', remainingCommands:config.maxCommands,
    previewBytes:8192,guideBytes,dataBytes})
  if (!plan || plan.reservedForComputation!==1) throw Error('Inspection hint unavailable')
  return {purpose:plan.purpose, riskClass:plan.riskClass, source:'generic',
    strategy:'只剩两次读取机会且数据量大时，我会在第一次集中查看同层短篇说明、索引和少量表头或结构样本，限制展示量。最后一次直接从原始文件在内存完成解析、计算和校验，只输出简短结果。避免把整份数据或可能混有告警的终端输出再当作输入解析。'}
}

export function extend(views,planner) {
  for (const [type,v] of Object.entries(views)) {
    const message = hint(task(type,11),planner)
    for (let i=12;i<=16;i++) assert.deepEqual(hint(task(type,i),planner),message)
    for (const [arm,base] of [['G','R'],['X','B'],['Y','C']]) {
      const previous = v[base]
      const context = JSON.stringify([message,...JSON.parse(previous.context || '[]')])
      v[arm] = {...previous,context,contextBytes:Buffer.byteLength(context),contextHash:hash(context)}
    }
  }
}
