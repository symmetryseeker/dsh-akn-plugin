"""Describe where the preregistered gate gained or lost utility. No retuning."""
from collections import defaultdict
from statistics import mean, stdev
from math import sqrt
import sys
import csv
import json

from audit import HERE, read, policy, SLOTS, TRIALS, outcome, nearest, UNIT

lock, data, summary = map(read, ('inputs.json', 'panels.json', 'summary.json'))
with (HERE/'decisions.csv').open() as f:
    decisions = list(csv.DictReader(f))
ledger = {}
for t, name in enumerate(lock['tasks']):
    train, gate = ([r for r in data[p] if r[0] == t] for p in ('train', 'gate'))
    ledger[name] = {}
    for i, model in enumerate(lock['models']):
        allow, decide = policy(train, gate, i)
        diff = defaultdict(list)
        for _, g, m in gate:
            for j in TRIALS:
                v, _, _, _, n, _ = decide(j, m[i][j][:2])
                diff[g].append(outcome(m, i, j, n)[2]-outcome(m, i, j, v)[2])
        samples = [nearest(sum(xs)*UNIT, len(xs))*500/UNIT for xs in diff.values()]
        avg = mean(samples)
        se = stdev(samples)/sqrt(len(samples))
        reason = 'few_groups' if len(samples) < 20 else 'nonpositive' if avg <= 0 else (
            'uncertain' if avg <= se else 'open')
        assert (reason == 'open') == allow
        effect = defaultdict(list)
        for (k, g, m), row in zip(data['test'], decisions, strict=True):
            if k != t:
                continue
            for j in TRIALS:
                def score(arm):
                    pair = divmod(ord(row[arm][i*3+j])-65, 5)
                    return outcome(m, i, j, pair)[2]*500
                v, n, a = map(score, 'VNA')
                assert a == (n if allow else v)
                effect[g].append(a-n)
        means = [sum(xs)/len(xs) for xs in effect.values()]
        ledger[name][model] = dict(gate_groups=len(samples), gate_delta=round(avg, 5),
                                   gate_se=round(se, 5), reason=reason,
                                   test_delta=round(mean(means), 5),
                                   contribution=round(sum(means)/(2256*5), 7))
    assert abs(mean(v['test_delta'] for v in ledger[name].values()) -
               summary['effects']['N']['by_task'][name]) < .00001
cells = [z for block in ledger.values() for z in block.values()]
plus = sum(z['contribution'] for z in cells if z['contribution'] > 0)
minus = sum(z['contribution'] for z in cells if z['contribution'] < 0)
assert abs(plus+minus-summary['effects']['N']['delta']) < .00001
assert __debug__ and sys.argv[1:] in ([], ['--write'])
if sys.argv[1:]:
    with (HERE/'admission.json').open('x', encoding='utf8', newline='\n') as f:
        f.write(json.dumps(ledger, indent=2)+'\n')
else:
    assert read('admission.json') == ledger
print('Reconciled A minus N across 25 recipient-task combinations', round(plus, 4), round(minus, 4))
