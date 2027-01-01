// Materialize the reference set for the independent Python verifier only.
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {generate} from '../dispatching/planner.mjs'
const shops=JSON.parse(readFileSync(join(process.argv[2],'shops.json')))
writeFileSync(join(process.argv[2],'originals.json'),JSON.stringify(shops.map(s=>
  Array.from({length:16},(_,i)=>generate(s,i>>2,i%4)))))
