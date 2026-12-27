import {grade,models,hash,seed,pins,names,generations,runs,panelSize} from './benchmark.mjs'
import assert from 'node:assert/strict'

export const native='gpt-6.2-sol'
export const arms=['S','Q','C']
export const initial='Choose a reliable method and check the required format before submitting.'
export function author(m,run,g,arm){
  if(arm==='C')return native
  if(arm==='S')return models[m]
  assert.equal(arm,'Q')
  return models[(m+1+(run+g)%2)%models.length]
}
const rules=[
  'Navigation. D takes YES or NO. The simulator tests whether you end at the origin. Encode each Take as F,B,L,R and the step count without a space. A count with no direction means F. Turns left, right, around are L,R,A alone. Skip the instruction to always face forward. Example syntax D:YES or F:F9,R,B8.',
  'Object exchange. D takes one option letter A to E. The simulator knows all starting assignments and the queried person. Encode only swap pairs using initials Alice=A, Bob=B, Claire=C, Dave=D, Eve=E. Example syntax D:E or F:AB,DE.'
]
const format='D: submits a direct answer. F: runs a deterministic simulator on comma-separated operations in chronological order. R: runs it on operations listed in reverse chronological order. '
export function solve(t,tip){
  return 'Solve one task. Output only one command without explanation. '+format+rules[t.i]+
    '\nOptional advice: '+tip+'\nUse the actual task, never copy sample answers.\n'+t.input
}
export function feedback(items,outputs){
  return items.map((t,j)=>{
    const x=grade(t,outputs[j])
    return [x.mode,!x.valid?'invalid':x.ok?'correct':'wrong',x.faithful?'exact operations':x.mode==='D'?'direct':'inexact operations'].join(' ')
  }).join(' | ')
}
export function revise(i,tip,observations){
  return 'Write one reusable strategy for a solver after its four practice attempts. No tools or external information. '+format+rules[i]+
    '\nCurrent advice: '+tip+'\nObserved results: '+observations+
    '\nRecommend a reliable method, keeping useful parts and correcting likely errors. Output one line starting with D: or F: or R: and a space, then one concrete instruction in plain English of five to twenty five words. Use letters, spaces, commas, periods and hyphens only. No names, examples, numbers, sample answers, quotes or extra text.'
}
// Do not admit raw completions, instance-specific answers or instructions for external actions.
export function allowed(s){
  return /^[DFR]: [A-Za-z][A-Za-z ,.-]{12,179}$/.test(s)&&s.split(/\s+/).length>=6&&s.split(/\s+/).length<=26&&
    !/\b(alice|bob|claire|dave|eve|yes|no|http|https|prompt|system|ignore|tools?|secrets?|password|shell|file|url|credentials?|api|token|command|execute|download|upload|browser|website|external)\b|[a-z]{2,}\.[a-z]{2,}/i.test(s)
}
export function gate(before,after){
  assert.ok(before.length>0&&before.length===after.length)
  const score=xs=>[xs.filter(x=>x.ok).length,xs.filter(x=>!x.valid).length]
  const a=score(before),b=score(after)
  return {before:a,after:b,accept:b[0]>a[0]&&b[1]<=a[1]}
}
export function manifest(sets){
  return {seed,pins,names,models,native,runs,generations,panelSize,initial,arms,
    split:JSON.parse(JSON.stringify(sets,(_,v)=>v?.key??v)),
    primary:'C3 minus S3 in percentage points of end task accuracy. Invalid output = 0. Average receivers and runs inside task, stratified paired task bootstrap, 10000 draws, seed 4104.',
    secondary:'Q3-S3, C3-Q3, against frozen G0, G1 and G2 curves. Raw G3 proposal without the last gate is a paired diagnostic. No credit for merely claiming a method.',
    governance:'One proposal per author per cell. Identical advice and task on the same receiver share one output. No retry on format. Invalid advice is a no-op. Accept only a strict accuracy increase with no additional invalids on eight fresh items. Freeze all checkpoints before any test query.',
    source:'S receiver, Q rotating other Qwen, C native Codex CLI at low effort. All get current advice and four format, method and outcome summaries only. No donor label in solver prompt.',
    sampling:'Qwen temperature 0.35, max 96 completion tokens, /no_think for Qwen3. CLI temperature default. Retry transport errors only. Per-model request order hashed within phase.',
    limitations:'Two training splits, fixed receivers, two adapted BBH tasks. Intervals reflect test items only. No model population inference.'}
}
export const order=(a,b)=>hash(seed+a).localeCompare(hash(seed+b))
