import {spawn,execFileSync} from 'node:child_process'
import {mkdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js'
import assert from 'node:assert/strict'
import {hash,names} from './benchmark.mjs'
import {native,allowed} from './policy.mjs'

const basic=Object.fromEntries(Object.entries(process.env).filter(([k])=>
  /^(PATH|USERPROFILE|SYSTEMROOT|WINDIR|TMP|TEMP|APPDATA|LOCALAPPDATA|HOME|PATHEXT|COMSPEC|SYSTEMDRIVE|PROGRAMDATA|PROGRAMFILES)$/i.test(k)))
const cliEnv={...basic}
for(const key of ['HTTPS_PROXY','HTTP_PROXY','NO_PROXY','CODEX_HOME'])if(process.env[key])cliEnv[key]=process.env[key]
const cmd=process.platform==='win32'?'codex.exe':'codex'
export function version(){return execFileSync(cmd,['--version'],{env:cliEnv,encoding:'utf8',windowsHide:true}).trim()}
export function codex(dir,prompt){
  const cwd=resolve(dir,'cli')
  mkdirSync(cwd,{recursive:true})
  const args=['exec','--ignore-user-config','--model',native,'--effort','low','--disable','plugins','--disable','apps',
    '--ephemeral','--skip-git-repo-check','--no-read-memories','--no-subagents','--web-search','disabled','--sandbox','read-only','--json','-']
  return new Promise((ok,fail)=>{
    const p=spawn(cmd,args,{cwd,env:cliEnv,windowsHide:true,stdio:['pipe','pipe','ignore'],timeout:90000})
    let out=''
    p.on('error',()=>fail(Error('CLI start')))
    p.stdin.on('error',()=>{})
    p.stdout.setEncoding('utf8').on('data',v=>{out+=v})
    p.on('close',code=>{
      try{
        const events=out.trim().split(/\r?\n/).map(JSON.parse)
        const done=events.find(e=>e.type==='turn.completed')
        const items=events.filter(e=>e.type==='item.completed').map(e=>e.item)
        if(code||!done)throw Error('CLI incomplete')
        const final=items.filter(x=>x.type==='agent_message').at(-1)
        const clean=items.every(x=>['agent_message','reasoning'].includes(x.type))
        ok({text:clean&&final?final.text.trim():'',input:done.usage.input_tokens,output:done.usage.output_tokens,tools:!clean})
      }catch{fail(Error('CLI incomplete'))}
    })
    p.stdin.end(prompt+'\n')
  })
}
export function backend(base){
  const key=process.env.GPUSTACK_API_KEY
  delete process.env.GPUSTACK_API_KEY
  assert.ok(key)
  const url=new URL(base.replace(/\/+$/,'')+'/chat/completions')
  assert.ok(url.protocol==='https:'&&!url.username&&!url.password&&!url.hash&&!url.search)
  return async (model,prompt)=>{
    const r=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(45000),
      headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
      body:JSON.stringify({model,messages:[{role:'user',content:prompt}],temperature:0.35,max_tokens:96,stream:false})})
    if(!r.ok)throw Error('HTTP '+r.status)
    const x=await r.json(),c=x.choices?.[0]
    const s=String(c?.message?.content??'').replace(/<think>[\s\S]*?<\/think>/gi,'').trim()
    return {text:c?.finish_reason==='stop'&&!s.includes(key)&&!/[<>]|gpustack_/i.test(s)?s:'',
      input:x.usage?.prompt_tokens,output:x.usage?.completion_tokens}
  }
}

// Separate study-only H0 database per proposal. No default store or user configuration.
export async function publish(dir,id,i,tip){
  assert.ok(allowed(tip)&&/^[a-f0-9]{64}$/.test(id))
  const folder=resolve(dir,'isolated')
  mkdirSync(folder,{recursive:true})
  const db=join(folder,id+'-'+crypto.randomUUID()+'.sqlite')
  const client=new Client({name:'aen-study04',version:'1'})
  const call=async(name,args)=>{
    const r=await client.callTool({name,arguments:args})
    if(r.isError)throw Error('AEN failed '+name)
    return JSON.parse(r.content[0].text)
  }
  try{
    await client.connect(new StdioClientTransport({command:process.execPath,args:[resolve('dist/codex.js'),'--store',db],env:basic,stderr:'ignore'}))
    const {digest}=await call('experience_draft',{family:'mathematics',title:'Public reasoning study '+id.slice(0,12),strategy:tip,
      avoid:'Unverified suggestion. Check on fresh problems before use.',tags:[names[i]]})
    assert.match(digest,/^(sha256:)?[a-f0-9]{64}$/)
    execFileSync(process.execPath,[resolve('dist/aen.js'),'--store',db,'approve',digest],{env:basic,stdio:'pipe',windowsHide:true})
    const {cards}=await call('experience_search',{taxonomy:['mathematics',names[i]],riskClass:'read_only',maxCards:1})
    assert.equal(cards.length,1)
    const x=cards[0],experienceId=x.experienceId??x.experienceRef?.experienceId
    assert.ok(experienceId&&x.digest===digest&&x.maxEvidenceLevel==='H0'&&x.summary===tip)
    const uri='aexp://experiences/'+encodeURIComponent(experienceId)+'/revisions/1/recipe'
    const recipe=JSON.parse((await client.readResource({uri})).contents[0].text)
    assert.ok(JSON.stringify(recipe).includes(x.summary))
    return {id,experienceId,digest,level:x.maxEvidenceLevel,revision:1,advice:x.summary,recipeHash:hash(recipe)}
  }finally{await client.close()}
}
