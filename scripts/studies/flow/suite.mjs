// Run the full sequence from one terminal. The repeat plan must precede any held-out request.
import {spawn,execFileSync} from 'node:child_process'
import {existsSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'

const [dir,base]=process.argv.slice(2)
if(!dir||!base||!process.env.GPUSTACK_API_KEY)throw Error('Supply a fresh output folder with panel.json, a base URL and the protected environment variable')
const args=(file,action)=>[fileURLToPath(new URL(file+'.mjs',import.meta.url)),action,dir,base]
const opts={stdio:'inherit',windowsHide:true}
const planned=()=>existsSync(join(dir,'repeat-plan.json'))
if(existsSync(join(dir,'frozen.json'))&&!planned())throw Error('Cannot plan repeats after freezing')
const main=spawn(process.execPath,args('run','live'),opts)
const done=once(main,'exit')
try{
  while(!planned()&&!existsSync(join(dir,'plan.json'))&&main.exitCode===null&&!main.signalCode)await delay(250)
  if(!planned())execFileSync(process.execPath,args('repeat','plan'),opts)
  const [code]=await done
  if(code!==0)throw Error('Primary run interrupted')
  execFileSync(process.execPath,args('repeat','live'),opts)
}finally{
  if(!planned()&&main.exitCode===null&&!main.signalCode)main.kill()
}
