import {spawn} from 'node:child_process'
import {createServer} from 'node:http'
import {randomUUID} from 'node:crypto'
import {join,dirname} from 'node:path'
import {mkdtempSync,writeFileSync,mkdirSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {promisify} from 'node:util'
import {inflateSync,gunzipSync,zstdDecompressSync} from 'node:zlib'
const registry=new Map()
const server=createServer(async(req,res)=>{
  const id=req.url.split('/')[1],entry=registry.get(id)
  const send=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(data))}
  if(!entry)return send(404,{})
  const {host,task,call}=entry
  try {
    const chunks=[]
    for await (const b of req)chunks.push(b)
    const enc=req.headers['content-encoding'],raw=Buffer.concat(chunks)
    const buf=enc==='zstd'?zstdDecompressSync(raw):enc==='gzip'?gunzipSync(raw):raw
    const body=buf.length?JSON.parse(buf):{}
    const route=req.url.split('?')[0].split('/').at(-1)
    if(route==='count_tokens')return send(200,{input_tokens:1000})
    if(!['messages','completions','responses'].includes(route))return send(404,{})
    const incoming=JSON.stringify(body.input||body.messages||[])
    if(host==='dsh'&&!body.tools?.length&&body.messages?.[0]?.role==='system'){
      entry.other++
      res.writeHead(200,{'content-type':'text/event-stream'})
      return res.end('data: '+JSON.stringify({model:body.model,choices:[{index:0,delta:{role:'assistant',content:'Local study'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n')
    }
    if(!incoming.includes(JSON.stringify(task).slice(1,-1))){
      entry.other++
      return send(400,{error:{message:'Wrong test input'}})
    }
    entry.calls++
    if(entry.calls>2)return send(400,{error:{message:'Single reply limit'}})
    entry.route=route
    if(entry.calls===2)entry.received=incoming.includes('LOCAL_NOTE_'+id)&&incoming.includes(JSON.stringify(entry.payload).slice(1,-1))
    const reply=await call(body,entry)
    const tool=!!reply?.note
    const text=tool?'request_note':reply
    if(tool){
      entry.requested=true;entry.payload=reply.note
      writeFileSync(join(entry.cwd,'note.txt'),'LOCAL_NOTE_'+id+' '+reply.note)
    }
    const callid='call_'+id, file_path=join(entry.cwd,'note.txt'),params=JSON.stringify({file_path})
    if(typeof text!=='string'||!text)throw Error('NO_OUTPUT')
    entry.returned=text
    let stream=body.stream
    const msg='msg_'+id,resp='resp_'+id,model=body.model
    if(stream)res.writeHead(200,{'content-type':'text/event-stream; charset=utf-8','cache-control':'no-cache'})
    const event=(type,o)=>res.write((type?'event: '+type+'\n':'')+'data: '+JSON.stringify(type?{type,...o}:o)+'\n\n')
    if(tool&&route==='completions'){
      const obj={id,model,object:'chat.completion.chunk',created:Math.floor(Date.now()/1000)}
      event('',{...obj,choices:[{index:0,delta:{role:'assistant',tool_calls:[{index:0,id:callid,type:'function',function:{name:'read',arguments:params}}]},finish_reason:null}]})
      event('',{...obj,choices:[{index:0,delta:{},finish_reason:'tool_calls'}]})
      res.write('data: [DONE]\n\n')
    }else if(tool&&route==='messages'){
      const message={id:msg,type:'message',role:'assistant',model,content:[],stop_reason:null,stop_sequence:null,usage:{input_tokens:0,output_tokens:0}}
      event('message_start',{message})
      event('content_block_start',{index:0,content_block:{type:'tool_use',id:callid,name:'Read',input:{}}})
      event('content_block_delta',{index:0,delta:{type:'input_json_delta',partial_json:params}})
      event('content_block_stop',{index:0})
      event('message_delta',{delta:{stop_reason:'tool_use',stop_sequence:null},usage:{output_tokens:0}})
      event('message_stop',{})
    }else if(tool){
      const response={id:resp,model,created_at:Math.floor(Date.now()/1000),object:'response',status:'in_progress',output:[]}
      const item={id:'fc_'+id,type:'function_call',call_id:callid,namespace:'mcp__labreader',name:'read_note',arguments:'{}',status:'completed'}
      let seq=0
      const push=(k,x)=>event('response.'+k,{sequence_number:seq++,...x})
      push('created',{response})
      push('output_item.added',{item:{...item,arguments:'',status:'in_progress'},output_index:0})
      push('function_call_arguments.delta',{item_id:item.id,output_index:0,delta:'{}'})
      push('function_call_arguments.done',{item_id:item.id,output_index:0,arguments:'{}'})
      push('output_item.done',{item,output_index:0})
      push('completed',{response:{...response,status:'completed',output:[item]}})
    }else if(route==='completions'){
      const obj={id,model,object:'chat.completion.chunk',created:Math.floor(Date.now()/1000)}
      if(!stream)return send(200,{...obj,object:'chat.completion',choices:[{index:0,message:{role:'assistant',content:text},finish_reason:'stop'}]})
      event('',{...obj,choices:[{index:0,delta:{role:'assistant',content:text},finish_reason:null}]})
      event('',{...obj,choices:[{index:0,delta:{},finish_reason:'stop'}]})
      res.write('data: [DONE]\n\n')
    }else if(route==='messages'){
      const m={id:msg,type:'message',role:'assistant',model,content:[],stop_reason:null,stop_sequence:null,usage:{input_tokens:0,output_tokens:0}}
      if(!stream)return send(200,{...m,content:[{type:'text',text}],stop_reason:'end_turn'})
      event('message_start',{message:m})
      event('content_block_start',{index:0,content_block:{type:'text',text:''}})
      event('content_block_delta',{index:0,delta:{type:'text_delta',text}})
      event('content_block_stop',{index:0})
      event('message_delta',{delta:{stop_reason:'end_turn',stop_sequence:null},usage:{output_tokens:0}})
      event('message_stop',{})
    }else{
      const response={id:resp,model,created_at:Math.floor(Date.now()/1000),object:'response',status:'in_progress',output:[]}
      const item={id:msg,type:'message',status:'in_progress',role:'assistant',content:[]}
      const part={type:'output_text',text,annotations:[]}
      const final={...item,status:'completed',content:[part]}
      const complete={...response,status:'completed',output:[final]}
      if(!stream)return send(200,complete)
      let seq=0
      const push=(k,x)=>event('response.'+k,{sequence_number:seq++,...x})
      push('created',{response})
      push('output_item.added',{item,output_index:0})
      const meta={item_id:msg,output_index:0,content_index:0}
      push('content_part.added',{...meta,part:{...part,text:''}})
      push('output_text.delta',{...meta,delta:text})
      push('output_text.done',{...meta,text})
      push('content_part.done',{...meta,part})
      push('output_item.done',{output_index:0,item:final})
      push('completed',{response:complete})
    }
    res.end()
  }catch(e){
    entry.localError=e.code??e.name
    if(!res.headersSent)send(400,{error:{message:'Benchmark gateway failure'}})
    else res.end()
  }
})
export async function start(){
  server.listen(0,'127.0.0.1')
  await new Promise(ok=>server.once('listening',ok))
}
export function stop(){server.closeAllConnections();server.close()}
const safeEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(path|pathext|comspec|systemroot|windir|systemdrive|os|processor_architecture|number_of_processors|programfiles|programfiles\(x86\)|programdata|temp|tmp|public)$/i.test(k)))
const sessions=mkdtempSync(join(tmpdir(),'aen-science-'))
const dsh=process.env.STUDY_DSH
const claude=process.env.STUDY_CLAUDE
export async function run(host,task,call,debug=false){
  const id=randomUUID(),home=join(sessions,id),cwd=join(home,'work')
  mkdirSync(cwd,{recursive:true})
  const entry={host,task,call,calls:0,other:0,started:Date.now(),cwd}
  registry.set(id,entry)
  const base='http://127.0.0.1:'+server.address().port+'/'+id
  const env={...safeEnv,NODE_COMPILE_CACHE:join(sessions,'compile'),USERPROFILE:home,HOME:home,APPDATA:home,LOCALAPPDATA:home,NO_PROXY:'*',NO_COLOR:'1',DSH_HOME:join(home,'dsh'),
    CODEX_HOME:join(home,'codex'),CLAUDE_CONFIG_DIR:join(home,'claude'),DEEPSEEK_API_KEY:'local-benchmark',DEEPSEEK_BASE_URL:base,
    ANTHROPIC_API_KEY:'local-benchmark',ANTHROPIC_BASE_URL:base,CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1',DISABLE_AUTOUPDATER:'1',DISABLE_TELEMETRY:'1',DISABLE_ERROR_REPORTING:'1'}
  mkdirSync(env.CODEX_HOME)
  writeFileSync(join(env.CODEX_HOME,'config.toml'),'model_provider="lab"\nmodel="local-eval"\n[model_providers.lab]\nname="lab"\nbase_url="'+base+'/v1"\nwire_api="responses"\nrequest_max_retries=0\nstream_max_retries=0\nsupports_websockets=false\n[mcp_servers.labreader]\ncommand="node"\nargs=['+JSON.stringify(fileURLToPath(new URL('./readnote.mjs',import.meta.url)).replaceAll('\\','/'))+']\nenabled=true\n')
  const [cmd,...args]=host==='dsh'?[process.execPath,dsh,'--profile','headless',task]:
    host==='codex'?['codex.exe','exec','--disable','plugins','--disable','apps','--ephemeral','--skip-git-repo-check','--no-read-memories','--no-subagents','--web-search','disabled','--sandbox','read-only','--json','-']:
    [claude,'--bare','-p','--strict-mcp-config','--no-session-persistence','--tools','Read','--allowedTools','Read','--permission-mode','dontAsk','--model','claude-sonnet-4-6','--output-format','json']
  if(!cmd || (host==='dsh'&&!dsh)) throw Error('Set STUDY_DSH and STUDY_CLAUDE')
  const start=Date.now()
  const p=spawn(cmd,args,{cwd,windowsHide:true,env})
  let out='',err=''
  let turnTime,terminal
  const finished=new Promise(ok=>{terminal=ok})
  p.stdout.setEncoding('utf8').on('data',b=>{
    out+=b
    if((host==='codex'&&out.includes('"turn.completed"')) ||
       (host==='dsh'&&entry.returned && out.trim()===entry.returned.trim())){
      turnTime=Date.now()-start;terminal('completed')
    }
  })
  p.stderr.on('data',b=>err+=b.toString())
  p.stdin.on('error',()=>{})
  p.stdin.end(host==='dsh'?'':task)
  const timer=setTimeout(()=>p.kill(),debug?30000:65000)
  const exited=new Promise(resolve=>{p.on('error',e=>{err+=e.code;resolve(-1)});p.on('exit',c=>setTimeout(()=>resolve(c),120));p.on('close',resolve)})
  exited.then(()=>{clearTimeout(timer);p.stdout.destroy();p.stderr.destroy();p.stdin.destroy()})
  const code=await Promise.race([exited,finished])
  if(code==='completed'){
    // Stop only our isolated process after the final turn or exact answer echo.
    if(p.exitCode===null)p.kill()
    await exited
  }
  registry.delete(id)
  let text=''
  try{
    if(host==='dsh')text=out.trim()
    if(host==='claude')text=JSON.parse(out).result.trim()
    if(host==='codex')text=out.trim().split(/\r?\n/).map(l=>JSON.parse(l)).findLast(o=>o.item?.type==='agent_message')?.item.text.trim()
  }catch{}
  const match=!!entry.returned&&text===entry.returned.trim()
  if(debug)console.log({host,ms:Date.now()-start,turnTime,code,route:entry.route,calls:entry.calls,received:entry.received,other:entry.other,match,localError:entry.localError,
    stderrLength:err.length})
  return {host,ms:Date.now()-start,code,route:entry.route,calls:entry.calls,other:entry.other,match,requested:!!entry.requested,received:!!entry.received,text:match?text:''}
}
