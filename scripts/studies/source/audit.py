"""Recompute routing with integer arithmetic, then join the test outcomes."""
from bisect import bisect_right
from collections import Counter, defaultdict
from itertools import chain
from math import sqrt
from pathlib import Path
from statistics import mean, stdev
import csv
import hashlib
import json
import sys

HERE = Path(__file__).resolve().parent
ARMS = 'OPHVSCGRAU'
SLOTS = range(5)
UNIT = 10**6
LIMITS = [UNIT << i for i in range(5)]


def read(name):
    return json.loads((HERE / name).read_bytes())


def nearest(x, n):
    return (2*x + n) // (2*n)


def views():
    return [[i*5+j for j in SLOTS] for i in SLOTS] + [[i*5+j for i in SLOTS] for j in SLOTS]


def features(t, panel, labels):
    support = Counter(labels[k][0] for k in panel)
    levels, pairs = {}, {}
    for k in panel:
        label, nll = labels[k]
        b, reps, source = bisect_right(LIMITS, nll), support[label], k//5
        key = (b, min(reps, 3), t, source)
        levels[k] = (key[:2], key[:3], key)
        pairs[k] = (source, b//2, reps > 1)
    return levels, pairs


def calibrate(rows):
    counts, hits, opportunities, totals = Counter(), Counter(), Counter(), Counter()
    wins = [[0]*5 for _ in range(10)]
    for t, m in rows:
        for s, row in enumerate(m):
            wins[t][s] += sum(x[2]*x[4] for x in row)
        cells = list(chain.from_iterable(m))
        labels = [x[:2] for x in cells]
        for panel in views():
            levels, pairs = features(t, panel, labels)
            for i in panel:
                for level in levels[i]:
                    counts[level] += 1
                    hits[level] += cells[i][2]
                for j in panel:
                    if labels[i][0] != labels[j][0]:
                        key = pairs[i], pairs[j]
                        opportunities[key] += 1
                        d = cells[j][2] - cells[i][2]
                        totals[key] += 2 if d > 0 else -3 if d < 0 else 0

    def evaluate(t, panel, labels):
        levels, pairs = features(t, panel, labels)
        q = {}
        for i in panel:
            v = UNIT//2
            for k, mass in zip(levels[i], (4, 48, 24)):
                v = nearest(hits[k]*UNIT + mass*v, counts[k]+mass)
            q[i] = v
        order = sorted(panel, key=lambda j: (-q[j], labels[j][1]))
        best = order[0]
        decisions = {}
        for i in panel:
            def score(j):
                if labels[i][0] == labels[j][0]:
                    return 0
                k = pairs[i], pairs[j]
                prior = 2*q[j]-3*q[i]
                return nearest(totals[k]*UNIT + prior*64, opportunities[k]+64)

            winner = max([i] + order, key=score)
            accept = score(best) > 0
            marginal = labels[i][0] != labels[best][0] and 2*q[best] > 3*q[i]
            decisions[i] = (winner, best, best if accept else i, best if marginal else i)
        return decisions

    policy = dict(wins=wins, strongest=[row.index(max(row)) for row in wins])
    assert policy == read('policy.json')
    return evaluate, policy['strongest']


def reconstruct(t, m, evaluate, strongest):
    cells = list(chain.from_iterable(m))
    labels = [x[:2] for x in cells]
    result = {a: [None]*25 for a in ARMS}
    for pos, panel in enumerate(views()):
        decision = evaluate(t, panel, labels)
        copies = Counter(labels[k][0] for k in panel)
        vote = min(panel, key=lambda k: (-copies[labels[k][0]], labels[k][1], cells[k][3] if pos < 5 else k))
        for k in panel:
            if pos < 5:
                result['O'][k] = k
                result['P'][k] = decision[k][0]
                result['H'][k] = next(j for j in panel if cells[j][4])
                result['V'][k] = vote
            else:
                for a, choice in zip('ACGR', decision[k]):
                    result[a][k] = choice
                result['U'][k] = vote
    result['S'] = [next(i for i, x in enumerate(cells) if i//5 == strongest[t] and x[4])]*25
    return result


def check(data, lock):
    assert [t for t, _ in data['fit']] == lock['fitTopics']
    layout = json.dumps([r[:2] for r in data['test']], separators=(',', ':')).encode()
    assert hashlib.sha256(layout).hexdigest() == lock['layout']
    assert len(data['test']) == 7459 and {g for _, g, _ in data['test']} == set(range(7449))
    for r in data['fit'] + data['test']:
        assert len(r[-1]) == 5
        for row in r[-1]:
            assert sorted(c[3] for c in row) == list(SLOTS)
            assert sum(c[4] for c in row) == 1
            assert all(len(c) == 6 and c[4] in (0, 1) and 0 <= c[0] <= 24 and c[1] >= 0 for c in row)
            assert min(c[1] for c in row) == next(c[1] for c in row if c[4])
    evaluate, strongest = calibrate(data['fit'])
    with (HERE / 'choices.csv').open() as f:
        reader = csv.reader(f)
        assert next(reader) == ['topic', 'group', *ARMS]
        for t, g, m in data['test']:
            result = reconstruct(t, m, evaluate, strongest)
            encoded = [''.join(chr(k+65) for k in result[a]) for a in ARMS]
            assert next(reader) == [str(t), str(g), *encoded]
        assert next(reader, None) is None


def group_mean(groups, values):
    d = defaultdict(list)
    for g, x in zip(groups, values):
        d[g].append(x)
    return [sum(v)/len(v) for v in d.values()]


def comparison(groups, xs, ys, z=1.96):
    micro = [x-y for x, y in zip(xs, ys)]
    v = group_mean(groups, micro)
    sd = stdev(v)
    center = mean(v)
    width = z*sd/sqrt(len(v))
    return dict(delta=center, low=center-width, high=center+width, sd=sd, micro=mean(micro))


def grade(data, lock):
    groups, topics = [], []
    utility, accuracy, cost = ({a: [] for a in ARMS} for _ in range(3))
    counts = {a: Counter() for a in ARMS}
    receivers = [{a: [] for a in ARMS} for _ in SLOTS]
    routes = [[Counter(chosen=0, gain=0, harm=0) for _ in SLOTS] for _ in SLOTS]
    episodes = Counter()
    with (HERE / 'choices.csv').open() as f:
        for (t, g, m), line in zip(data['test'], csv.DictReader(f)):
            groups.append(g)
            topics.append(t)
            cells = list(chain.from_iterable(m))
            hits = [c[2] for c in cells]
            assert all(h in (0, 1) for h in hits)
            assert len(set((c[0], c[2]) for c in cells)) == len(set(c[0] for c in cells))
            tokens = [c[5] for c in cells]
            chosen = {a: [ord(c)-65 for c in line[a]] for a in ARMS}
            for a, ids in chosen.items():
                scores = [hits[k] for k in ids]
                gains = [int(y>x) for x, y in zip(hits, scores)]
                harms = [int(y<x) for x, y in zip(hits, scores)]
                fee = 0 if a == 'O' else 4.5
                u = [1000*x-1500*y-fee for x, y in zip(gains, harms)]
                counts[a].update(gain=sum(gains), harm=sum(harms), correct=sum(scores))
                accuracy[a].append(sum(scores)/25)
                utility[a].append(sum(u)/25)
                for i in SLOTS:
                    receivers[i][a].append(sum(u[5*i:5*i+5])/5)
                n = sum(tokens)/5
                if a == 'O':
                    n /= 5
                if a == 'S':
                    n = sum(x[5] for x in m[ids[0]//5])
                cost[a].append(n)
            for i, k in enumerate(chosen['A']):
                r = routes[i//5][k//5]
                r.update(chosen=1, gain=int(hits[k] > hits[i]), harm=int(hits[k] < hits[i]))
                if not hits[i]:
                    episodes['wrong'] += 1
                    if any(hits[i % 5::5]):
                        episodes['shared_can_fix'] += 1
                        episodes['shared_missed'] += int(not hits[k])
                    if any(hits[i//5*5:i//5*5+5]):
                        episodes['private_can_fix'] += 1
                        episodes['private_missed'] += int(not hits[chosen['P'][i]])
                j = chosen['G'][i]
                if j != k:
                    episodes['different_from_G'] += 1
                    episodes['better_than_G'] += int(hits[k] > hits[j])
                    episodes['worse_than_G'] += int(hits[k] < hits[j])
    arms = {a: dict(counts[a], utility=mean(group_mean(groups, utility[a])),
                    accuracy=mean(group_mean(groups, accuracy[a])), tokens=mean(group_mean(groups, cost[a])))
            for a in ARMS}
    contrasts = {a: comparison(groups, utility['A'], utility[a]) for a in 'PHGCSVURO'}
    eligible = True
    for stage in ['PH', *'GCSVUR']:
        passed = all(contrasts[a]['low'] > 10 and contrasts[a]['micro'] > 0 for a in stage)
        for a in stage:
            contrasts[a]['status'] = ('pass' if passed else 'fail') if eligible else 'descriptive'
        eligible = eligible and passed
    contrasts['O']['status'] = 'descriptive'
    risk = {name: dict(comparison(groups, v['A'], v['P'], 2.58),
                       utility=mean(group_mean(groups, v['A'])),
                       private=mean(group_mean(groups, v['P'])),
                       helm=mean(group_mean(groups, v['H'])))
            for name, v in zip(lock['models'], receivers)}
    relations = {}
    for t, name in enumerate(lock['topics']):
        ids = [i for i, value in enumerate(topics) if value == t]
        values = {a: mean(group_mean([groups[i] for i in ids], [utility[a][i] for i in ids])) for a in ARMS}
        relations[name] = dict(n=len(ids), **{a: values['A']-values[a] for a in 'PHGCS'})
    return dict(groups=len(set(groups)), items=len(groups), positions=len(groups)*25, arms=arms,
                contrasts=contrasts, receivers=risk, safe=all(v['low'] >= -10 for v in risk.values()),
                relations=relations, routes=routes, opportunities=episodes)


def rounded(x):
    if isinstance(x, dict):
        return {k: rounded(v) for k, v in x.items()}
    if isinstance(x, list):
        return [rounded(v) for v in x]
    return round(x, 6) if isinstance(x, float) else x


if __name__ == '__main__':
    assert __debug__ and sys.argv[1:] in ([], ['--write'])
    data, lock = read('panels.json'), read('inputs.json')
    check(data, lock)
    results = rounded(grade(data, lock))
    target = HERE / 'summary.json'
    if sys.argv[1:]:
        with target.open('x', encoding='utf8', newline='\n') as f:
            f.write(json.dumps(results, indent=2) + '\n')
    else:
        assert json.loads(target.read_bytes()) == results
    print('Verified all 1,864,750 choices. Joint test', results['contrasts']['P']['status'],
          'Receiver check', results['safe'])
