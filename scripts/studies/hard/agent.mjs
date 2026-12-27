import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createInterface } from 'node:readline'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { config, grade, prompt, hash } from './protocol.mjs'

export const flags = ['exec', '--ephemeral', '--ignore-user-config', '--no-read-memories',
  '--no-subagents', '--web-search', 'disabled', '--disable', 'apps', '--disable', 'hooks',
  '--disable', 'memories', '--sandbox', 'read-only', '--skip-git-repo-check',
  '--json','--effort',config.effort,'--model',config.model]

export async function run(item, arm, view) {
  const {context, ...retrieval} = view
  const question = prompt(item,context)
  const exits = []
  const dir = mkdtempSync(join(tmpdir(),'aen-task-'))
  let final, usage, error, stopped, commands = 0, successfulCommands = 0, computed = false
  try {
    for (const [name, text] of Object.entries(item.files)) writeFileSync(join(dir,name), text, {flag:'wx'})
    const start = performance.now()
    const child = spawn('codex',[...flags,'-C',dir,'-'], { cwd:dir,stdio:['pipe','pipe','ignore'] })
    const closed = once(child,'close')
    function stop(reason) {
      if (stopped) return
      stopped = reason
      child.kill('SIGTERM')
    }
    const timer = setTimeout(() => stop('timeout'), config.timeoutMs)
    try {
      child.stdin.on('error', () => stop('stdin'))
      child.stdin.end(question)
      for await (const line of createInterface({input:child.stdout})) {
        const e = JSON.parse(line)
        if (e.type === 'turn.completed') usage = e.usage
        if (e.type === 'turn.failed' || e.type === 'error') error = e.error?.message ?? e.message ?? 'unknown'
        if (e.type === 'item.started' && e.item.type === 'command_execution' &&
            ++commands > config.maxCommands) stop('command_budget')
        if (e.type !== 'item.completed') continue
        if (e.item.type === 'command_execution') exits.push(e.item.exit_code)
        if (e.item.type === 'command_execution' && e.item.exit_code === 0) {
          successfulCommands++
          if (/\b(?:node|python3?|awk)\b/.test(e.item.command)) computed = true
        }
        if (e.item.type === 'agent_message' && e.item.phase === 'final_answer') final = e.item.text
      }
      const [code] = await closed
      const elapsedMs = Math.round(performance.now() - start)
      const status = (stopped === 'stdin' ? 'infra_error' : stopped) ?? (code !== 0 || !usage ? 'infra_error' : successfulCommands ? 'completed' : 'no_shell')
      if (status === 'infra_error') console.error('Agent unavailable', item.id, arm, String(error).slice(0,150))
      let answer = null
      try { answer = JSON.parse(final) } catch { /* Invalid JSON is a failed response. */ }
      const check = grade(item.expected,answer)
      return { id:item.id, arm, status, ...retrieval, elapsedMs, commands, successfulCommands, computed, exits,
        promptHash:hash(question), input:usage?.input_tokens ?? null, cached:usage?.cached_input_tokens ?? null,
        output:usage?.output_tokens ?? null, pass:status === 'completed' && check.pass, wrong:check.wrong, answer }
    } finally {
      clearTimeout(timer)
      if (child.exitCode === null && !child.signalCode) child.kill()
    }
  } finally { rmSync(dir,{recursive:true,force:true,maxRetries:5}) }
}
