"""Recompute every cap and assignment in Python before joining test scores."""
from collections import Counter, defaultdict
from itertools import product
from math import sqrt
from pathlib import Path
from statistics import mean, stdev
import csv
import hashlib
import importlib.util
import json
import sys

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('quota', HERE.parent/'quota'/'audit.py')
quota = importlib.util.module_from_spec(spec)
spec.loader.exec_module(quota)
SLOTS, STARTS = range(5), range(3)
ARMS = 'VUMFNABT'


def read(name):
    return json.loads((HERE/name).read_bytes())


def cell(i, first):
    label, nll = first
    return i*6 + 2*min(label, 2) + (nll >= 300000)


def calibrate(data):
    train, gate = ([(0, g, m) for t, g, _, m in data[p]] for p in ('train', 'gate'))
    rules, legacy = [], []
    samples = [defaultdict(list) for _ in range(30)]
    for i in SLOTS:
        allow, rule = quota.policy(train, gate, i)
        rules.append(rule)
        legacy.append(allow)
        for _, g, gold, m in data['gate']:
            for j in STARTS:
                first = m[i][j][:2]
                v, _, mixed, _, adaptive, _ = rule(j, first)
                def score(a):
                    return quota.outcome(m, i, j, a)[2]*500
                samples[cell(i, first)][g, gold].append((score(adaptive)-score(v), score(mixed)-score(v)))

    def clear(xs):
        return sum(xs) > 0 and sum(xs)**2 > sum(x*x for x in xs)

    def cap(entries):
        d = [[sum(v[k] for v in xs)*(6//len(xs)) for k in (0, 1)]+[gold]
             for (_, gold), xs in entries.items()]
        parts = [[r for r in d if r[2] == gold] for gold in (0, 1)]
        for k in (0, 1):
            if any(len(p) >= 5 and clear([-r[k]-60 for r in p]) for p in parts):
                continue
            if k == 0:
                if len(d) >= 20 and min(map(len, parts)) >= 5 and clear([r[0]-60 for r in d]):
                    return 2
            elif len(d) >= 10 and sum(r[1] for r in d) >= 0:
                return 1
        return 0
    caps = list(map(cap, samples))
    support = list(map(len, samples))
    assert dict(caps=caps, support=support, legacy=legacy) == read('policy.json')
    return rules, caps


def verify(data, lock, rows):
    assert {p: len(v) for p, v in data.items()} == lock['sizes']
    layout = {p: [r[:2] for r in v] for p, v in data.items()}
    assert hashlib.sha256(json.dumps(layout, separators=(',', ':')).encode()).hexdigest() == lock['layout']
    assert len({r[1] for p in data.values() for r in p}) == 8711
    rules, caps = calibrate(data)
    for (_, g, _, m), record in zip(data['test'], rows, strict=True):
        assert g == int(record['group']) and all(len(record[k]) == 15 for k in ['caps', *ARMS])
        for i, j in product(SLOTS, STARTS):
            first = m[i][j][:2]
            base = rules[i](j, first)
            k = caps[cell(i, first)]
            b, t = base[4] if k == 2 else base[0], base[(0, 2, 4)[k]]
            assert sum(x != i for x in t) <= k and k == int(record['caps'][3*i+j])
            for name, pair in zip(ARMS, (*base, b, t), strict=True):
                assert pair == divmod(ord(record[name][3*i+j])-65, 5)


def interval(xs, z):
    center, sd = mean(xs), stdev(xs)
    width = z*sd/sqrt(len(xs))
    return dict(n=len(xs), delta=center, low=center-width, high=center+width, sd=sd)


def grade(data, lock, rows):
    names = 'O'+ARMS
    scores, outcomes = ({a: [] for a in names} for _ in range(2))
    totals = {a: Counter(gain=0, harm=0, tokens=0, invalid=0) for a in names}
    assigned = {a: [0, 0, 0] for a in ARMS}
    route = [[0]*5 for _ in SLOTS]
    levels = [Counter(n=0, utility_vs_V=0, utility_vs_B=0, gain=0, harm=0) for _ in range(3)]
    for part in data.values():
        for frame, g, gold, m in part:
            assert gold in (0, 1) and len(m) == 5 and frame in range(9)
            for votes in m:
                assert len(votes) == 3
                for code, nll, hit, tokens in votes:
                    assert int(code == gold) == hit and tokens >= 0 and nll >= 0
    for (frame, g, gold, m), row in zip(data['test'], rows, strict=True):
        choices = {a: [] for a in names}
        hits = Counter()
        for i, j in product(SLOTS, STARTS):
            start = m[i][j]
            cap = int(row['caps'][3*i+j])
            for a in names:
                vote = start
                totals[a]['tokens'] += start[3]
                if a != 'O':
                    x, y = divmod(ord(row[a][3*i+j])-65, 5)
                    first, second = m[x][(j+1) % 3], m[y][(j+2) % 3]
                    totals[a]['tokens'] += first[3]+second[3]
                    if first[0] == second[0]:
                        vote = first
                    assigned[a][int(x != i)+int(y != i)] += 1
                    if a == 'T':
                        route[i][x] += 1
                        route[i][y] += 1
                totals[a]['invalid'] += int(vote[0] > 1)
                hits[a] += vote[2]
                change = vote[2]-start[2]
                totals[a]['gain'] += int(change > 0)
                totals[a]['harm'] += int(change < 0)
                choices[a].append(change*(1000 if change > 0 else 1500)-(0 if a == 'O' else 2.25))
            d = choices['T'][-1]
            levels[cap].update(n=1, utility_vs_V=d-choices['V'][-1], utility_vs_B=d-choices['B'][-1],
                               gain=int(d > 0), harm=int(d < -2.25))
        for name in names:
            scores[name].append([sum(choices[name][3*i:3*i+3])/3 for i in SLOTS])
            outcomes[name].append(hits[name]/15)
    labels = [[n for n, row in enumerate(data['test']) if row[2] == gold] for gold in (0, 1)]
    n = len(data['test'])
    assert n == 6470 and sum(map(sum, route)) == 30*n
    values = {a: [sum(xs)/5 for xs in scores[a]] for a in names}
    by_group = {}
    for t, name in enumerate(lock['frames']):
        for y, indices in enumerate(labels):
            subset = [i for i in indices if data['test'][i][0] == t]
            by_group[f'{name}/{y}'] = dict(n=len(subset), **{
                a: mean(outcomes[a][i] for i in subset) for a in names})
    arms = {}
    for a in names:
        c = totals[a]
        each = [mean(outcomes[a][i] for i in sub) for sub in labels]
        worst = min(by_group, key=lambda k: by_group[k][a])
        arms[a] = dict(gain=c['gain'], harm=c['harm'], invalid=c['invalid'], tokens=c['tokens']/(15*n),
                       utility=mean(values[a]), accuracy=mean(outcomes[a]), by_label=each,
                       balanced=mean(each), worst_group=worst, minimum=by_group[worst][a])
    effects, risk = {}, {}
    eligible = True
    for base in 'VBAUNMFO':
        diff = interval([x-y for x, y in zip(values['T'], values[base])], 1.96)
        per = {name: interval([x[i]-y[i] for x, y in zip(scores['T'], scores[base])], 2.58)
               for i, name in enumerate(lock['models'])}
        protected = all(v['low'] >= -10 for v in per.values())
        passed = diff['low'] > 10 and protected
        status = ('pass' if passed else 'fail') if eligible and base != 'O' else 'descriptive'
        effects[base] = dict(diff, protected=protected, status=status)
        risk[base] = per
        eligible = eligible and passed
    guard = [interval([values['T'][i]-values['V'][i] for i in sub], 2.24) for sub in labels]
    assert sum(x['n'] for x in levels) == n*15
    for k in 'VB':
        assert abs(sum(x['utility_vs_'+k] for x in levels)/(n*15)-effects[k]['delta']) < 1e-6
    assert levels[0]['utility_vs_B'] == levels[2]['utility_vs_B'] == 0
    for row in levels:
        for k in 'VB':
            row['utility_vs_'+k] /= n*15
    return dict(arms=arms, comparisons=effects, receivers=risk, labels=guard,
                label_check=all(d['low'] >= -10 for d in guard), caps=levels,
                assignments=assigned, routes=route, frames=by_group)


if __name__ == '__main__':
    assert __debug__ and sys.argv[1:] in ([], ['--write'])
    lock = read('inputs.json')
    panels = read('panels.json')
    with (HERE/'decisions.csv').open() as f:
        choices = list(csv.DictReader(f))
    verify(panels, lock, choices)
    result = quota.rounded(grade(panels, lock, choices))
    if sys.argv[1:]:
        with (HERE/'summary.json').open('x', encoding='utf8', newline='\n') as f:
            f.write(json.dumps(result, indent=2)+'\n')
    else:
        assert result == read('summary.json')
    print('Reproduced 776400 allocations. Registered result', result['comparisons']['V']['status'],
          'Label check', result['label_check'])
