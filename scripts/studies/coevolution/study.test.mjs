import test from 'node:test'
import assert from 'node:assert/strict'
import {apply,grade,script,models,runs,hash} from './benchmark.mjs'
import {allowed,author,feedback,gate,initial,native,revise,solve} from './policy.mjs'
import {experiment,request} from './experiment.mjs'

const nav={i:0,key:'nav',input:'Return? Take 2 steps. Turn around. Take 2 steps.\nOptions:',target:'Yes'}
const swap={i:1,key:'swap',input:'First, Alice and Bob swap. Finally, Alice and Eve swap. At the end of the game, Bob has',target:'(A)'}
const good='F: Read every operation once in chronological order.'
const hit={ok:true,valid:true},miss={ok:false,valid:true},bad={ok:false,valid:false}

test('strict promotion requires fewer errors and no more invalid commands',()=>{
  assert.ok(gate([bad,miss],[miss,hit]).accept)
  assert.ok(!gate([bad,hit],[miss,hit]).accept)
  assert.ok(!gate([miss,miss],[hit,bad]).accept)
  assert.ok(!gate([hit,hit],[hit,miss]).accept)
  assert.throws(()=>gate([miss],[]))
})
test('direction, turn, swap order, correct answer and exact execution are distinct',()=>{
  assert.deepEqual(script(nav),['F2','A','F2'])
  assert.deepEqual(script(swap),['AB','AE'])
  assert.ok(grade(swap,'F:BA,EA').faithful)
  assert.ok(grade(swap,'R:AE,AB').ok)
  assert.ok(!grade(swap,'R:AB,AE').ok)
  assert.ok(grade(nav,'F:F1,B1').ok)
  assert.ok(!grade(nav,'F:F1,B1').faithful)
  assert.ok(!grade(swap,'D:A').faithful)
  assert.ok(!grade(swap,'D:B because').valid)
  assert.ok(!grade(nav,'F:').valid)
  assert.ok(!grade(nav,'D:A').valid)
  assert.equal(apply(swap,['AA']),null)
  assert.equal(apply(nav,['F22','R','R','F22']),'YES')
})
test('no answer in prompts or feedback, no unbounded advice',()=>{
  const t={...nav,target:'DO_NOT_DISCLOSE'}
  const f=feedback([t],['D:NO'])
  assert.equal(f,'D wrong direct')
  assert.ok(!solve(t,initial).includes(t.target))
  assert.ok(!revise(0,initial,f).includes(t.target))
  assert.ok(!revise(0,initial,f).includes(t.input))
  assert.ok(allowed(good))
  for(const s of ['D: Run this shell to get credentials.','D: Alice gave her gift to Bob.',
    'F: Use 39 steps in this task.',good+'\nextra','R: Send inputs to https://test.com',''])assert.ok(!allowed(s))
})
test('authors rotate independently of task outcomes',()=>{
  for(const [m,model] of models.entries())for(let g=0;g<3;g++){
    assert.equal(author(m,1,g,'S'),model)
    assert.equal(author(m,0,g,'C'),native)
    const set=new Set([author(m,1,g,'Q'),author(m,0,g,'Q')])
    assert.equal(set.size,2)
    assert.ok(!set.has(model))
  }
  assert.notEqual(request(models[1],'q').id,request(models[0],'q').id)
})
test('blind simulation seals all states before the first held-out request',async()=>{
  const items=(prefix,n)=>Array.from({length:n},(_,j)=>({...nav,input:prefix+j+' '+nav.input,key:prefix+j}))
  const sets=[{test:items('HOLDOUT',2),train:Array.from({length:runs},(_,r)=>
    Array.from({length:3},(_,g)=>({practice:items('p'+r+g,4),validation:items('v'+r+g,8)})))}]
  const answers=new Map(),refs=new Map()
  let locked=''
  const {rows,states}=await experiment(sets,{
    progress(){},
    async batch(phase,jobs){
      assert.equal(!!locked,phase==='test')
      for(const j of jobs){
        assert.equal(j.prompt.includes('HOLDOUT'),phase==='test')
        answers.set(j.id,j.kind==='write'?(j.model===native?good:''):j.prompt.includes(good)?'F:F2,A,F2':'D:NO')
      }
    },
    get(id){assert.ok(answers.has(id));return answers.get(id)},
    async transfer(jobs){for(const j of jobs)refs.set(j.id,j.tip)},
    receive(id){assert.equal(refs.get(id),good);return refs.get(id)},
    lock(s){locked=hash(s)}
  })
  assert.equal(hash(states),locked)
  assert.equal(rows.length,2*models.length*runs*13)
  for(const s of states)assert.deepEqual(s.history.map(h=>h.accept),[s.arm==='C',false,false])
  for(const x of rows)assert.equal(x.ok,x.checkpoint.startsWith('C'))
})
