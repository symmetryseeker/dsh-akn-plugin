import { execute, rows } from './execute.mjs'
import { singles, combinations, extension, selected } from './cases.mjs'
import { empty } from './protocol.mjs'

const folder = process.argv[2]
if (!folder) throw Error('Specify a private output directory')
for (const [phase,types] of [['screen',singles],['joint',combinations],['extension',extension]]) {
  const views = Object.fromEntries(types.map(t=>[t,{A:empty}]))
  if (!rows(folder,phase).length || rows(folder,phase).length !== 4*types.length) {
    await execute({phase,folder,types,arms:['A'],views})
  }
  const eligible = selected([...rows(folder,'screen'),...rows(folder,'joint'),...rows(folder,'extension')])
  console.log(phase,'selected',eligible)
  if (eligible.length>=2) break
}
