import {execFileSync} from 'node:child_process'
import {mkdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js'
import assert from 'node:assert/strict'
import {hash} from './common.mjs'
const basic=Object.fromEntries(Object.entries(process.env).filter(([k])=>
  /^(PATH|USERPROFILE|SYSTEMROOT|WINDIR|TMP|TEMP|APPDATA|LOCALAPPDATA|HOME|PATHEXT|COMSPEC|SYSTEMDRIVE|PROGRAMDATA|PROGRAMFILES)$/i.test(k)))
// Separate study-only H0 database per proposal. No default store or user configuration.
export async function publish(dir,id,tip){
  assert.ok(typeof tip==='string'&&tip.length<=640&&tip.length>5&&/^[a-f0-9]{64}$/.test(id))
  const folder=resolve(dir,'isolated')
  mkdirSync(folder,{recursive:true})
  const db=join(folder,id+'-'+crypto.randomUUID()+'.sqlite')
  const client=new Client({name:'aen-chronicle',version:'1'})
  const call=async(name,args)=>{
    const r=await client.callTool({name,arguments:args})
    if(r.isError)throw Error('AEN failed '+name)
    return JSON.parse(r.content[0].text)
  }
  try{
    await client.connect(new StdioClientTransport({command:process.execPath,args:[resolve('dist/codex.js'),'--store',db],env:basic,stderr:'ignore'}))
    const {digest}=await call('experience_draft',{family:'scientific-research',title:'Archived lessons '+id.slice(0,12),strategy:tip,
      avoid:'Unverified suggestion. Check on fresh problems before use.',tags:['past-science']})
    assert.match(digest,/^(sha256:)?[a-f0-9]{64}$/)
    execFileSync(process.execPath,[resolve('dist/aen.js'),'--store',db,'approve',digest],{env:basic,stdio:'pipe',windowsHide:true})
    const {cards}=await call('experience_search',{taxonomy:['scientific-research','past-science'],riskClass:'read_only',maxCards:1})
    assert.equal(cards.length,1)
    const x=cards[0],experienceId=x.experienceId??x.experienceRef?.experienceId
    assert.ok(experienceId&&x.digest===digest&&x.maxEvidenceLevel==='H0'&&x.summary===tip)
    const uri='aexp://experiences/'+encodeURIComponent(experienceId)+'/revisions/1/recipe'
    const recipe=JSON.parse((await client.readResource({uri})).contents[0].text)
    assert.ok(JSON.stringify(recipe).includes(x.summary))
    return {id,experienceId,digest,level:x.maxEvidenceLevel,revision:1,advice:x.summary,recipeHash:hash(recipe)}
  }finally{await client.close()}
}
