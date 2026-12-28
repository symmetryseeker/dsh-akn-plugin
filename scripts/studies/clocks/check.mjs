// Independent replay. Compute per-period pair utility directly from positive/negative
// changes, then update memory only when a feedback period becomes visible.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const [header, ...lines] = read('panel.csv').trim().split(/\r?\n/).map(l=>l.split(','));
const K = 41, ids = Array.from({length:K}, (_,i)=>i);
const grid = f => ids.map(i=>ids.map(j=>f(i,j)));
const sum = a => a.reduce((x,y)=>x+y,0);
const largest = a => a.indexOf(Math.max(...a));
const data = new Map();
for (const [category,number,count,...scores] of lines) {
  const n = +count, totals = scores.slice(0,K).map(Number), diffs = grid(()=>0);
  let cursor = K;
  for (const i of ids) for (let j=i+1; j<K; ++j) {
    diffs[i][j] = diffs[j][i] = +scores[cursor++];
  }
  const gain = grid((i,j)=>(diffs[i][j]+totals[j]-totals[i])/2);
  const util = grid((i,j)=>4*gain[i][j]-6*gain[j][i]-(i===j ? 0 : 40000*n));
  if (!data.has(category)) data.set(category,[]);
  data.get(category)[Number(number)+1]={n,totals,gain,util};
}
const categories = [...data.keys()].sort();
const warm = categories.map(c=>data.get(c)[0]);
const anchor = largest(ids.map(i=>sum(warm.map(x=>x.totals[i]))));
const self = ids.slice(), fixed = ids.map(()=>anchor);

function ranking(matrix) {
  return matrix.map((a,i)=>Math.max(...a) > 0 ? largest(a) : i);
}
function policies(stream) {
  const bank = grid((i,j)=>sum(warm.map(x=>x.util[i][j])));
  const initial = ranking(bank);
  const recent = [initial], long = [initial];
  for (const [t, row] of stream.entries()) {
    const maps = {local:[self],global:[fixed],category:[ids.map(()=>row.specialist)]};
    for (const [h,history] of [['recent',recent],['long',long]]) for (const lag of [1,4]) {
      const prefix = h+lag;
      const sync = Array.from({length:5},(_,r)=>history[Math.max(0,history.length-lag-r)]);
      const stagger = sync.map((_,r)=>ids.map(i=>sync[(i+r)%5][i]));
      const repaired = stagger.map(a=>ids.map(i=>{
        if (i===anchor) return i;
        const j=a[i];
        return a[j]===j ? j : anchor;
      }));
      maps[prefix]=[sync[0]];
      maps[prefix+'_sync']=sync;
      maps[prefix+'_stagger']=stagger;
      maps[prefix+'_repair']=repaired;
    }
    row.decisions = maps;
    for (const i of ids) for (const j of ids) bank[i][j]+=row.util[i][j];
    long.push(ranking(bank));
    recent.push(ranking(grid((i,j)=>row.util[i][j]+(t>0 ? stream[t-1].util[i][j] : 0))));
  }
}

function count(a, b) {
  const v = sum(a.map((j,i)=>b.util[i][j]));
  const g = sum(a.map((j,i)=>b.gain[i][j]));
  const l = sum(a.map((j,i)=>b.gain[j][i]));
  const switches = a.filter((j,i)=>i!==j).length*b.n;
  const wrong = a.filter(j=>a[j]!==j).length;
  // Repeated composition reaches a self-loop within K steps exactly for acyclic maps.
  let ends = a;
  if (wrong) for (let k=0; k<6; ++k) ends=ends.map(j=>ends[j]);
  const cycle = Number(ends.some(j=>a[j]!==j));
  return [v,0,g,l,switches,cycle,wrong,1,K*b.n];
}

const result=JSON.parse(read('summary.json'));
assert.deepEqual(header.slice(3,3+K),result.models);
assert.equal(result.models[anchor],result.globalAnchor);
for (const offset of categories.keys()) {
  const order = categories.slice(offset).concat(categories.slice(0,offset));
  const stream = order.flatMap(c=>{
    const [first,...rest]=data.get(c);
    const specialist = largest(first.totals);
    assert.equal(result.models[specialist],result.categoryAnchors[c]);
    return rest.map(row=>({...row,specialist}));
  });
  policies(stream);
  const ref = result.starts[order[0]];
  assert.deepEqual(Object.keys(stream[0].decisions).sort(),Object.keys(ref.raw).sort());
  for (const [m, records] of Object.entries(ref.raw)) {
    const total = Array(9).fill(0), change = total.slice();
    const hash = createHash('sha256');
    for (const [t,b] of stream.entries()) {
      const actions = b.decisions[m];
      hash.update(Buffer.from(actions.flat()));
      const measures = actions.map(a=>count(a,b));
      const worst = Math.min(...measures.map(v=>v[0]));
      for (const u of measures) {
        u[1]=worst;
        for (const [i,x] of u.entries()) {
          total[i]+=x;
          if (t>9 && t%10<2) change[i]+=x;
        }
      }
    }
    assert.equal(hash.digest('hex'),ref.actions[m]);
    assert.deepEqual([total,change],records);
  }
}
console.log('Verified all 19 policies across 5 orders, including graph metrics and transitions.');

// Study 34. Increment a global table and a table per category only on release.
const extension = JSON.parse(read('categories.json'));
const totals = { overall: {}, transition: {} };
const add = (a,b) => a.map((x,j)=>x+b[j]);
const update = (a,b) => ({
  totals: add(a.totals,b.totals),
  util: a.util.map((row,i)=>add(row,b.util[i]))
});
const value = a => a[0]/(4000*a[8]);
const close = (actual,expected) => assert.ok(Math.abs(actual-expected)<5.01e-9);
for (const offset of categories.keys()) {
  const order = categories.slice(offset).concat(categories.slice(0,offset));
  const stream = order.flatMap(c=>data.get(c).slice(1).map(row=>[c,row]));
  for (const name of Object.keys(extension.overall)) {
    const [scope,mode,kind] = name.split('_');
    const bank = Object.fromEntries(categories.map(c=>[c,data.get(c)[0]]));
    bank.global = warm.reduce(update);
    const lag = mode==='fixed' ? Infinity : Number(kind.at(-1));
    assert.ok([1,4,Infinity].includes(lag));
    let total = Array(9).fill(0), changed = total.slice();
    for (const [t,[category,batch]] of stream.entries()) {
      if (t>=lag) {
        const [c,row] = stream[t-lag];
        bank[c] = update(bank[c],row);
        bank.global = update(bank.global,row);
      }
      const visible = bank[scope==='global' ? 'global' : category];
      const action = kind.startsWith('pair') ? ranking(visible.util) : ids.map(()=>largest(visible.totals));
      const stats = count(action,batch);
      assert.equal(stats[6],0);
      total = add(total,stats);
      if (t>=10 && t%10<2) changed = add(changed,stats);
    }
    close(value(total),extension.byStart[order[0]][name]);
    for (const [key,stats] of [['overall',total],['transition',changed]]) {
      totals[key][name] = add(totals[key][name] ?? Array(9).fill(0),stats);
    }
  }
}
for (const [key,table] of Object.entries(totals)) {
  assert.equal(Object.keys(table).length,12);
  for (const [name,a] of Object.entries(table)) {
    const x = extension[key][name];
    close(value(a),x.V);
    close(a[2]/(1000*a[8]),x.gain);
    close(a[3]/(1000*a[8]),x.loss);
    close(a[4]/a[8],x.rate);
  }
}
console.log('Verified 12 category controls across all 5 orders, including transitions.');
