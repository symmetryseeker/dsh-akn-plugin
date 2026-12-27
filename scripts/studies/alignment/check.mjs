// Independent implementation from the source rows and the exported history indices.
// Do not read the reference results until the candidate decisions are frozen.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8');
const [header,...raw] = read('panel.csv').trim().split(/\r?\n/);
const draws = JSON.parse(readFileSync(0,'utf8'));
const panel = raw.map(line => line.split(','));
const S = 1_000_000, fee = S/100, ids = [0,1,2,3,4];
const modes = ['A','B','C','D','rates','lower','strong','full','local'];
const train = panel.filter(r => r[0]==='train').map(r => r.slice(2).map(Number));
const sum = a => a.reduce((x,y) => x+y,0);
const best = (s,i) => s[i]===Math.max(...s) ? i : s.indexOf(Math.max(...s));
const delta = d => d < 0 ? 3*d : 2*d;
const cache = rows => {
  const totals = ids.map(j => sum(rows.map(r => r[j])));
  const v = ids.map(i => ids.map(j => j===i ? 0 :
    sum(rows.map(r => delta(r[j]-r[i])))-2*fee*rows.length));
  return {totals,v};
};

function actions(history) {
  const full = cache(history);
  const strong = full.totals.indexOf(Math.max(...full.totals));
  assert.equal(draws.length,10);
  return draws.map(block => {
    assert.equal(block.length,500);
    const batches = block.map(ix => {
      assert.equal(ix.length,14);
      assert.equal(new Set(ix).size,14);
      return cache(ix.map(i=>history[i]));
    });
    const select = (m,t,i) => {
      if (m==='local') return i;
      if (m==='strong') return strong;
      if (m==='full') return best(full.v[i],i);
      const values = ids.map(j => {
        if (i===j) return 0;
        const a = Math.min(i,j), b = Math.max(i,j);
        const offset = m==='A' ? 4*i+j-(j>i ? 1 : 0)
          : m==='B' ? a*(9-a)/2 + b-a-1 : m==='D' ? i : 0;
        const {v,totals:p} = batches[(t+offset)%block.length];
        if (m==='rates') return 2*(p[j]-p[i]-14*fee);
        if (m==='lower') {
          // Worst overlap given the two first moments.
          const joint = Math.max(0,p[j]+p[i]-14*S);
          return 2*(p[j]-joint)-3*(p[i]-joint)-2*14*fee;
        }
        return v[i][j];
      });
      return best(values,i);
    };
    return Object.fromEntries(modes.map(m => [m,block.map((_,t)=>ids.map(i=>select(m,t,i)))]));
  });
}
const frozen = actions(train);
const ref = JSON.parse(read('summary.json'));
assert.deepEqual(ref.names,header.split(',').slice(2));
assert.equal(ref.history, train.length);
for (const mode of modes) {
  const fingerprint = createHash('sha256').update(Buffer.from(frozen.flatMap(b=>b[mode].flat()))).digest('hex');
  assert.equal(fingerprint,ref.actions[mode]);
}
for (const [split,record] of Object.entries(ref.scores)) {
  const [name,task] = split.split('/');
  const rows = panel.filter(r=>r[0]===name && (!task || task===r[1])).map(r=>r.slice(2).map(Number));
  assert.equal(rows.length,record.n);
  const {v} = cache(rows);
  const loss = ids.map(i=>ids.map(j=>sum(rows.map(r=>Math.max(0,r[i]-r[j])))));
  for (const mode of modes) {
    let cycles=0,negatives=0;
    for (const [index,block] of frozen.entries()) {
      const utility=[], sums=ids.map(()=>0n);
      let cross=0n;
      for (const row of block[mode]) {
        const u = sum(row.map((j,i)=>v[i][j]));
        utility.push(u);
        negatives += Number(u<0);
        const tails = row.map((j,i)=>BigInt(loss[i][j]));
        // Sum over ordered pairs by subtracting the diagonal from the squared sum.
        let total=0n;
        for (const i of ids) {
          sums[i] += tails[i];
          total += tails[i];
          cross -= tails[i]*tails[i];
        }
        cross += total*total;
        cycles += Number(ids.some(i => {
          const seen = new Set();
          while (!seen.has(i)) { seen.add(i); i=row[i]; }
          return row[i]!==i;
        }));
      }
      const s = sums.reduce((a,b)=>a+b,0n);
      const cov = (500n*cross-s*s+sums.reduce((a,b)=>a+b*b,0n))/2n;
      const worst = utility.sort((a,b)=>a-b).slice(0,25);
      assert.deepEqual([sum(utility),sum(worst),String(cov)],record.blocks[mode][index]);
    }
    assert.equal(cycles/5000,record.results[mode].cycleRate);
    assert.equal(negatives/5000,record.results[mode].negativeRate);
  }
}
console.log('Verified 45,000 decision vectors and exact block utilities, lower tails and covariances across eight splits.');
