// This audit opens only the pre-test forecast commitment and its training output.
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {forecastDiameter} from '../../../dist/client.js'

const lock=JSON.parse(readFileSync(new URL('../forecast/lock.json',import.meta.url)))
const raw=readFileSync(join(process.argv[2],'predictions.ndjson'),'utf8').replaceAll('\r\n','\n')
const digest=createHash('sha256').update(raw).digest('hex')
assert.equal(digest,lock['predictions.ndjson'])
const seen=new Set()
const rows=raw.trimEnd().split('\n').map(line=>{
  // Avoid binary64 rounding of the original common-scale integer numerators.
  const [key,scale,predictions]=JSON.parse(line.replace(/(?<=[,\[])-?\d+(?=[,\]])/g,'"$&"'))
  assert.ok(BigInt(scale)>0n && !seen.has(key) && predictions.length===6)
  seen.add(key)
  return [key,forecastDiameter(predictions.slice(0,5))]
})
const file=new URL('diameters.json',import.meta.url)
const report='[\n'+rows.map(r=>JSON.stringify(r)).join(',\n')+'\n]\n'
if(process.argv[3]==='--publish') writeFileSync(file,report,{flag:'wx'})
assert.equal(readFileSync(file,'utf8').replaceAll('\r\n','\n'),report)
console.log('Checked',rows.length,'five-action diameters against the frozen predictions')
