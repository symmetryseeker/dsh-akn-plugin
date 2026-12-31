/** Necessary conditions only. Operators 1..4, variables 5..7, words 8..29.
 * A malformed candidate is encoded as []. No reference answer is an input.
 */
const op=x=>x>=1&&x<=4
const variable=x=>x>=5&&x<=7
const word=x=>x>=8&&x<=29
const equal=(a,b)=>a.length===b.length&&a.every((x,i)=>b[i]===x)
const sorted=xs=>xs.slice().sort((a,b)=>a-b)

function compatible(rule,result) {
  let pos=0,slots=0,words=0
  for (const symbol of [...rule,0]) {
    if (variable(symbol)) {slots++;continue}
    while (word(result[pos])) {pos++;words++}
    if (words<slots||words>2*slots||(result[pos]??0)!==symbol) return false
    if (symbol===0) return pos===result.length
    pos++
    slots=words=0
  }
  return false
}

export function classify(mode,task,answer) {
  const count=answer.filter(op).length
  const other=answer.length-count
  const syntax=count>=2&&count<=3&&other>=2&&other<=(mode===2?6:3)&&
    answer.every(x=>op(x)||(mode===2?word(x):variable(x)))
  if (!syntax) return 'syntax'
  if (mode===0) {
    return task.every(result=>compatible(answer,result))?'possible':'segments'
  }
  if (mode===1) {
    if (!task.slice(0,4).some(rule=>equal(rule,answer))) return 'options'
    return compatible(answer,task[4])?'possible':'segments'
  }
  if (mode!==2) throw new Error('Unknown task')
  const [rule,...bindings]=task
  if (!equal(rule.filter(op),answer.filter(op))) return 'operators'
  // Count output words without generating the substituted sequence.
  const words=[]
  for (const [v,...xs] of bindings) for (const item of rule) if (item===v) words.push(...xs)
  return equal(sorted(words),sorted(answer.filter(word)))?'possible':'counts'
}
