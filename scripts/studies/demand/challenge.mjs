// Post-hoc check. Every arm uses exactly the decisions from the extension.
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { route, protocols } from './simulate.mjs'

const file = name => new URL(name,import.meta.url)
const read = name => readFileSync(file(name),'utf8').replaceAll('\r\n','\n')
const panel = JSON.parse(read('check.json'))
const original = protocols.find(p => p.name === 'agree3')
const compact = {...original, name:'compact', compact:true}
const challenge = {...compact, name:'challenge', challenge:true}
const scenarios = [{type:'clean'}]
for (const type of ['single','withdraw','linked','hidden']) {
  for (const subject of 'ABCD') {
    for (const index of (['single','withdraw'].includes(type) ? [0,1] : [0])) {
      scenarios.push({type,subject,index})
    }
  }
}
for (const subject of ['AB','AC','AD','BC','BD','CD']) {
  for (const split of [false,true]) scenarios.push({type:'swap',subject,split})
}
const records = []
for (const fault of scenarios) {
  const expected = new Map()
  for (const protocol of [original,compact,challenge]) {
    const row = {fault:fault.split?'split':fault.type, subject:fault.subject??'-', provider:fault.index??'-',
      name:protocol.name, addedCorrect:0, addedWrong:0, badRule:0, messages:0, bytes:0, records:0, copies:0}
    for (const t of panel) {
      // Validate the assumed static replication assignment before the replay.
      for (const letter of 'ABCD') {
        const replicas = t.facts.filter(x => x.subject === letter)
        assert.equal(new Set(replicas.map(x => x.peer)).size,2)
        if (protocol.challenge) row.copies += replicas.filter(r =>
          !(fault.type === 'withdraw' && fault.subject === letter &&
          replicas.map(x => x.peer).sort()[fault.index] === r.peer)).length
      }
      const {decisions,traffic} = route(t,protocol,fault)
      if (protocol === original) expected.set(t.scope,decisions)
      if (protocol === compact || fault.type === 'clean' || fault.split) assert.deepEqual(decisions,expected.get(t.scope))
      for (const k of ['messages','bytes','records']) row[k] += traffic[k]
      for (const d of decisions) {
        if (d.resident || d.action === null) continue
        const valid = t.facts.find(x => x.subject === d.predicted).value === d.action
        const correct = valid && t.tickets.find(x => x.item === d.item).target === d.predicted
        if (!valid) row.badRule++
        if (correct) row.addedCorrect++
        else row.addedWrong++
      }
    }
    row.net3 = row.addedCorrect - 3*row.addedWrong
    records.push(row)
  }
}
const csv = [Object.keys(records[0]).join(','),...records.map(r => Object.values(r).join(','))].join('\n')+'\n'
if (process.argv.includes('--write')) writeFileSync(file('challenge.csv'),csv)
else assert.equal(read('challenge.csv') === csv,true,'Replica replay changed')
console.table(records.slice(0,3))
for (const kind of new Set(records.map(r => r.fault))) {
  const s = records.filter(r => r.name==='challenge' && r.fault===kind)
  console.log(kind,'minimum net',Math.min(...s.map(r => r.net3)),'maximum incorrect rules applied',Math.max(...s.map(r => r.badRule)))
}
