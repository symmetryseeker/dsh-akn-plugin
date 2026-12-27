// Post hoc protocol simulation over public historical bits. No sockets or live agents.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';

const path = name => new URL(name, import.meta.url);
const read = name => readFileSync(path(name), 'utf8');
const rows = read('panel.csv').trim().split(/\r?\n/).slice(1)
  .map(line => line.split(',')).filter(r => r[0] === 'history').map(r => r.slice(4).map(Number));
const {grid} = JSON.parse(read('summary.json'));
const n = rows.length, k = rows[0].length, hub = k;
assert.ok(k < 256 && n <= 255); // This experiment uses one-byte counts and IDs.
const ids = Array.from({length:k},(_,j) => j);
const columns = ids.map(i => Uint8Array.from(rows, r => r[i]));
const sum = a => a.reduce((s,v) => s+v,0);
const pack = col => {
  const b = Buffer.alloc(Math.ceil(n/8));
  col.forEach((x,t) => { b[t>>3] |= x << (t%8); });
  return b;
};
const unpack = buf => Uint8Array.from({length:n},(_,t) => (buf[t>>3] >> (t%8)) & 1);
columns.forEach(x => assert.deepEqual(unpack(pack(x)),x));

function simulate(s, mode) {
  const penalty = Math.round(s.penalty*100), fee = Math.round(s.fee*100);
  const tally = {messages:0, bytes:0, bitmapCopies:0};
  function send(src,dst,kind,body) {
    const wire = Buffer.concat([Buffer.from([src,dst,kind]),body]);
    tally.messages++;
    tally.bytes += wire.length;
    if (kind === 0) tally.bitmapCopies++;
    assert.deepEqual([...wire.subarray(0,3)], [src,dst,kind]);
    return wire.subarray(3);
  }
  const argmax = (x,i) => ids.reduce((a,b) =>
    x[b]>x[a] || (x[b]===x[a] && b!==i && (a!==i && b<a)) ? b : a,i);
  const dense = (cols,i) => argmax(cols.map((peer,j) => j===i ? 0 :
    sum(rows.map((_,t) => (peer[t]===cols[i][t] ? 0 : peer[t] ? 100 : -penalty)-fee))), i);
  let actions;
  if (mode === 'central') {
    const copies = columns.map((v,j) => unpack(send(j,hub,0,pack(v))));
    actions = ids.map(i => send(hub,i,2,Buffer.from([dense(copies,i)]))[0]);
  } else if (mode === 'broadcast') {
    actions = ids.map(i => dense(columns.map((v,j) =>
      i === j ? v : unpack(send(j,i,0,pack(v)))),i));
  } else {
    actions = ids.map(i => {
      const a = columns[i];
      const counts = columns.map((v,j) => i===j ? sum(a) : send(j,i,1,Buffer.from([sum(v)]))[0]);
      const lower=[], upper=[], trace=[];
      for (const j of ids) {
        const base = 100*(counts[j]-counts[i])-n*fee;
        lower.push(i===j ? 0 : base-(penalty-100)*Math.min(counts[i],n-counts[j]));
        upper.push(i===j ? 0 : base-(penalty-100)*Math.max(0,counts[i]-counts[j]));
      }
      function query(j) {
        trace.push(j);
        const localAtPeer = unpack(send(i,j,0,pack(a)));
        const loss = sum(localAtPeer.map((x,t) => x & (1-columns[j][t])));
        const seen = send(j,i,3,Buffer.from([loss]))[0];
        lower[j] = upper[j] = 100*(counts[j]-counts[i])-(penalty-100)*seen-n*fee;
      }
      if (mode === 'allPairs') for (const j of ids) if (i!==j) query(j);
      for (;;) {
        const best = argmax(lower,i);
        const alt = upper.slice();
        alt[best] = lower[best];
        if (argmax(alt,i)===best) {
          if (mode==='selective') assert.deepEqual(trace,s.audit[i]);
          return best;
        }
        const candidate = argmax(upper.map((v,j) => v===lower[j] ? -Infinity : v),i);
        assert.ok(upper[candidate]!==lower[candidate]);
        query(candidate);
      }
    });
  }
  assert.deepEqual(actions,s.actions);
  return tally;
}

const report = grid.map(s => ({
  penalty:s.penalty,fee:s.fee,
  ...Object.fromEntries(['allPairs','selective','broadcast','central'].map(m => [m,simulate(s,m)])),
}));
writeFileSync(path('messages.json'), JSON.stringify(report,null,2)+'\n');
console.log(report.find(r => r.penalty===1.5 && r.fee===0.01));
