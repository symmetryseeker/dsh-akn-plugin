"""Trace calibration vetoes and the support for correction. Descriptive only."""
import csv
import json
import sys
from collections import Counter, defaultdict
from itertools import product
from statistics import mean, stdev
from math import sqrt

from audit import HERE, read, calibrate, SLOTS, STARTS, quota, cell

data = read('panels.json')
rules, caps = calibrate(data)
groups = [defaultdict(list) for _ in range(30)]
for _, g, gold, m in data['gate']:
    for i, j in product(SLOTS, STARTS):
        v, _, mixed, _, adaptive, _ = rules[i](j, m[i][j][:2])
        def value(pair):
            return quota.outcome(m, i, j, pair)[2]*500
        groups[cell(i, m[i][j][:2])][g, gold].append((value(adaptive)-value(v), value(mixed)-value(v)))


def flags(groups, index):
    values = [(gold, mean(row[index] for row in rows)) for (_, gold), rows in groups.items()]
    sub = [[x for y, x in values if y == gold] for gold in (0, 1)]
    xs = [x for _, x in values]
    def se(rows):
        return stdev(rows)/sqrt(len(rows)) if len(rows) >= 2 else 0
    def avg(rows):
        return round(mean(rows), 6) if rows else None
    enough = len(xs) >= 10 if index else len(xs) >= 20 and min(map(len, sub)) >= 5
    signal = bool(xs) and (mean(xs) >= 0 if index else mean(xs)-se(xs) > 10)
    blocked = [len(p) >= 5 and mean(p)+se(p) < -10 for p in sub]
    reason = ('support' if not enough else 'signal' if not signal else
              'class' if any(blocked) else 'allowed')
    return dict(n=list(map(len, sub)), pooled=avg(xs), delta=list(map(avg, sub)),
                class_veto=blocked, reason=reason)


evidence = []
for k, group in enumerate(groups):
    d, l = flags(group, 0), flags(group, 1)
    cap = 2 if d['reason'] == 'allowed' else int(l['reason'] == 'allowed')
    assert cap == caps[k]
    evidence.append(dict(full=d, limited=l, starts=0))
counts = [Counter(wrong=0, no_correct_answer=0, no_pair=0, support=0, used=0) for _ in range(2)]
with (HERE/'decisions.csv').open() as f:
    for (_, g, gold, m), row in zip(data['test'], csv.DictReader(f), strict=True):
        assert int(row['group']) == g
        for i, j in product(SLOTS, STARTS):
            k = cell(i, m[i][j][:2])
            evidence[k]['starts'] += 1
            if m[i][j][2]:
                continue
            c = counts[gold]
            c['wrong'] += 1
            left = [x for x in SLOTS if m[x][(j+1) % 3][2]]
            right = [x for x in SLOTS if m[x][(j+2) % 3][2]]
            if not (left or right):
                c['no_correct_answer'] += 1
            elif not any(x != y or x == i for x, y in product(left, right)):
                c['no_pair'] += 1
            else:
                c['support'] += 1
            x, y = divmod(ord(row['T'][3*i+j])-65, 5)
            if x in left and y in right:
                c['used'] += 1
assert sum(c['used'] for c in counts) == read('summary.json')['arms']['T']['gain']
assert all(c['wrong'] == c['support']+c['no_correct_answer']+c['no_pair'] for c in counts)
reasons = Counter()
for r in evidence:
    reasons[r['full']['reason']] += r['starts']
assert sum(reasons.values()) == 97050
result = dict(full_by_reason=reasons, opportunities=counts, evidence=evidence)
assert __debug__ and sys.argv[1:] in ([], ['--write'])
if sys.argv[1:]:
    with (HERE/'barriers.json').open('x', encoding='utf8', newline='\n') as f:
        f.write(json.dumps(result, indent=2)+'\n')
else:
    assert result == read('barriers.json')
print('Verified condition counts and correction opportunities')
