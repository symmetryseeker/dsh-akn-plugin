// Independent centralized implementation using row-wise sums and direct enumeration.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const file = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const [header, ...lines] = file('panel.csv').trim().split(/\r?\n/).map(l => l.split(','));
const { names, grid, primary, localResolved } = JSON.parse(file('summary.json'));
const { panel } = JSON.parse(file('certificates.json'));
const ids = names.map((_, j) => j);
const sum = a => a.reduce((x, y) => x+y, 0);
const hash = r => createHash('sha256').update('aen-30/'+r).digest('hex');
const repos = [...new Set(lines.map(x => x[1]))].sort((a,b) => hash(a).localeCompare(hash(b)));
assert.equal(repos.length, 41);
assert.deepEqual(names, header.slice(4));
assert.equal(lines.length, 300);
assert.equal(new Set(lines.map(x => x[3])).size, 300);
for (const [t, row] of lines.entries()) {
  assert.equal(row[0], repos.indexOf(row[1]) < 20 ? 'history' : 'test');
  assert.equal(row[0], t < 148 ? 'history' : 'test');
  if (t && t !== 148) assert.ok(lines[t-1].slice(2,4).join() <= row.slice(2,4).join());
}
const bits = lines.map(x => x.slice(4).map(Number));
const test = bits.slice(148);
assert.equal(sum(test.flat()), localResolved);
const payoff = (a,b,w) => a === b ? 0 : b ? 100 : -w;
const argmax = (a, i) => ids.reduce((b, j) => a[j] > a[b] || (a[j] === a[b] && b !== i && j < b) ? j : b, i);

function policy(rows, i, method, w, fee) {
  const hist = rows.slice(0,148);
  const counts = ids.map(j => sum(hist.map(r => r[j])));
  const score = ids.map(j => {
    if (i === j) return 0;
    if (method === 'local') return -1;
    if (method === 'rates') return (counts[j]-counts[i])*100 - fee*hist.length;
    if (method === 'robust') {
      // Couple marginal successes in opposite orders to maximize regressions.
      return sum(hist.map((_, t) => payoff(t < counts[i], t >= hist.length-counts[j], w)-fee));
    }
    const subset = method === 'private' ? hist.filter((_,t) => (i+1+t%10)%11 === j) : hist;
    return sum(subset.map(r => payoff(r[i],r[j],w)-fee))/subset.length;
  });
  return argmax(score,i);
}

const inverted = bits.map((r,t) => t < 148 ? r : r.map(v => 1-v));
for (const entry of grid) {
  const w = Math.round(entry.penalty*100), fee = Math.round(entry.fee*100);
  const main = w === 150 && fee === 1;
  let expectation = 0;
  for (const method of ['local','private','rates','robust','full']) {
    const byRepo = Object.fromEntries(repos.slice(20).map(r => [r,0]));
    const perDirection = ids.map(i => {
      const j = policy(bits,i,method,w,fee);
      assert.equal(policy(inverted,i,method,w,fee), j);
      if (method === 'full') {
        assert.equal(j,entry.actions[i]);
        if (main) assert.equal(panel[i][1],primary.audit[i].length);
      }
      let gain=0, loss=0, score=0;
      for (const [t, row] of test.entries()) {
        gain += Number(row[j] > row[i]);
        loss += Number(row[j] < row[i]);
        const cents = payoff(row[i],row[j],w) - (i === j ? 0 : fee);
        byRepo[lines[t+148][1]] += cents;
        score += cents;
        if (method === 'full' && i !== j) {
          for (const other of ids) if (other !== i) expectation += payoff(row[i],row[other],w)-fee;
        }
      }
      return [j,gain,loss,score/100];
    });
    assert.equal(sum(Object.values(byRepo))/100,entry.V[method]);
    if (main) {
      assert.deepEqual(perDirection,primary.scores[method].byReceiver);
      assert.deepEqual(byRepo,primary.scores[method].byRepoCents);
    }
  }
  assert.equal(expectation/1000,entry.V.random);
}

for (const [m, testInfo] of Object.entries(primary.tests)) {
  const delta = repos.slice(20).map(r => primary.scores.full.byRepoCents[r]-primary.scores[m].byRepoCents[r]);
  const target = Math.abs(sum(delta));
  function count(t,total) {
    if (t === delta.length) return Number(Math.abs(total) >= target);
    return count(t+1,total+delta[t])+count(t+1,total-delta[t]);
  }
  assert.equal(count(0,0)/2**21,testInfo.p);
}
console.log('Verified 12 prices, all directions, held-out perturbations and three exact tests.');
