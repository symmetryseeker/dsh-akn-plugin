// Verify local Codex discovery and ABS reads without submitting a model turn.
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import assert from 'node:assert/strict'

const host = spawn('codex',['app-server'],{stdio:['pipe','pipe','ignore'],windowsHide:true})
const lines = createInterface({input:host.stdout})
const send = msg => host.stdin.write(JSON.stringify({jsonrpc:'2.0',...msg})+'\n')
const timeout = setTimeout(()=>host.kill(), 45000)
let verified = false
try {
  send({id:1,method:'initialize',params:{clientInfo:{name:'aen_check',version:'0.1.0'},capabilities:{experimentalApi:true}}})
  for await (const line of lines) {
    const reply = JSON.parse(line)
    if (!reply.id) continue
    if (reply.error) throw new Error(reply.error.message)
    if (reply.id === 1) {
      send({method:'initialized'})
      send({id:2,method:'mcpServerStatus/list',params:{serverName:'aen',detail:'full'}})
    } else if (reply.id === 2) {
      const aen = reply.result.data.find(s=>s.name==='aen')
      assert.ok(aen,'Missing Codex registration')
      assert.deepEqual(Object.keys(aen.tools).sort(),['experience_draft','experience_feedback','experience_search'])
      console.log('Codex discovered',Object.keys(aen.tools))
      send({id:3,method:'mcpServer/resource/read',params:{server:'aen',uri:'aexp://benchmarks/profiles'}})
    } else if (reply.id === 3) {
      const profiles = JSON.parse(reply.result.contents[0].text)
      assert.equal(profiles.length,8)
      console.log('Codex read profiles',profiles.map(p=>p.id))
      verified = true
      break
    }
  }
  assert.ok(verified,'Codex did not finish discovery')
} finally {
  clearTimeout(timeout)
  host.stdin.end()
  host.kill()
}
