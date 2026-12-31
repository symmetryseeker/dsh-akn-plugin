"""Independent integer reconstruction of the allocation, then a paired group audit."""
from collections import Counter, defaultdict
from itertools import permutations, product
from math import sqrt
from pathlib import Path
from statistics import mean, stdev
import csv
import hashlib
import json
import sys

HERE = Path(__file__).resolve().parent
SLOTS, TRIALS = range(5), range(3)
ARMS = 'VUMFNA'
UNIT = 10**6


def read(name):
    return json.loads((HERE/name).read_bytes())


def nearest(x, n):
    return (2*x+n)//(2*n)


def outcome(m, i, j, pair):
    a = m[i][j]
    if pair is None:
        return a[2], a[3], 0
    x, y = pair
    b, c = m[x][(j+1) % 3], m[y][(j+2) % 3]
    final = b if b[0] == c[0] else a
    delta = final[2]-a[2]
    return final[2], a[3]+b[3]+c[3], {-1: -3, 0: 0, 1: 2}[delta]


def contexts(j, first):
    label, nll = first
    band = (nll >= 50000)+(nll >= 300000)
    return [(), (0, j), (1, band), (2, label, band)]


def policy(train, gate, i):
    private = (i, i)
    actions = [private, *permutations(SLOTS, 2)]
    top = sorted((x for x in SLOTS if x != i),
                 key=lambda x: -sum(c[2] for _, _, m in train for c in m[x]))
    counts, totals = Counter(), defaultdict(Counter)
    for _, _, m in train:
        for j in TRIALS:
            values = [outcome(m, i, j, a)[2] for a in actions]
            for key in contexts(j, m[i][j][:2]):
                counts[key] += 1
                totals[key].update({a: v-values[0] for a, v in zip(actions, values)})

    def choose(levels):
        scores = dict.fromkeys(actions, 0)
        for k, mass in zip(levels, (60, 48, 72, 48)):
            for a in actions:
                scores[a] = nearest(UNIT*totals[k][a]+mass*scores[a], counts[k]+mass)
        return max(actions, key=scores.get)

    fixed = choose([()])
    blocks = defaultdict(list)
    for _, g, m in gate:
        for j in TRIALS:
            a = choose(contexts(j, m[i][j][:2]))
            blocks[g].append(outcome(m, i, j, a)[2]-outcome(m, i, j, private)[2])
    values = [nearest(sum(xs)*UNIT, len(xs)) for xs in blocks.values()]
    allow = len(values) >= 20 and sum(values) > 0 and sum(values)**2 > sum(x*x for x in values)

    def decide(j, first):
        proposal = choose(contexts(j, first))
        return (private, tuple(top[:2]), (i, top[0]), fixed, proposal, proposal if allow else private)

    return allow, decide


def verify(data, lock, choices):
    layout = {p: [r[:2] for r in rows] for p, rows in data.items()}
    digest = hashlib.sha256(json.dumps(layout, separators=(',', ':')).encode()).hexdigest()
    assert digest == lock['layout']
    assert sum(len({r[1] for r in rows}) for rows in data.values()) == len(
        {r[1] for rows in data.values() for r in rows})
    rules, admitted = {}, []
    for t in SLOTS:
        train, gate = ([r for r in data[p] if r[0] == t] for p in ('train', 'gate'))
        admitted.append([])
        for i in SLOTS:
            allow, rules[t, i] = policy(train, gate, i)
            admitted[t].append(allow)
    assert admitted == read('admitted.json')
    for (t, g, m), row in zip(data['test'], choices, strict=True):
        assert (t, g) == (int(row['topic']), int(row['group']))
        assert all(len(row[a]) == 15 for a in ARMS)
        for i, j in product(SLOTS, TRIALS):
            decisions = rules[t, i](j, m[i][j][:2])
            for a, pair in zip(ARMS, decisions, strict=True):
                assert pair == divmod(ord(row[a][3*i+j])-65, 5)
    return admitted


def average(groups, rows):
    table = defaultdict(list)
    for g, v in zip(groups, rows, strict=True):
        table[g].append(v)
    return [sum(xs)/len(xs) for xs in table.values()]


def interval(diffs, z):
    center = mean(diffs)
    sd = stdev(diffs)
    margin = z*sd/sqrt(len(diffs))
    return dict(delta=center, low=center-margin, high=center+margin, sd=sd)


def grade(data, lock, choices, admitted):
    arms = 'O'+ARMS
    scores = {a: [] for a in arms}
    stats = {a: Counter(gain=0, harm=0) for a in arms}
    good, tokens = ({a: [] for a in arms} for _ in range(2))
    groups, topics = [], []
    allocations = [[Counter() for _ in SLOTS] for _ in SLOTS]
    sent = [[0]*5 for _ in SLOTS]
    for (t, g, m), line in zip(data['test'], choices, strict=True):
        topics.append(t)
        groups.append(g)
        check = {}
        for row in m:
            for x, _, h, _ in row:
                assert h in (0, 1) and check.setdefault(x, h) == h
        for a in arms:
            gains = []
            correct = cost = 0
            for i, j in product(SLOTS, TRIALS):
                pair = None if a == 'O' else divmod(ord(line[a][3*i+j])-65, 5)
                hit, n, d = outcome(m, i, j, pair)
                correct += hit
                cost += n
                gains.append(500*d-(0 if a == 'O' else 2.25))
                stats[a]['gain'] += int(d > 0)
                stats[a]['harm'] += int(d < 0)
                if a == 'A':
                    allocations[t][i][str(sum(x != i for x in pair))] += 1
                    for x in pair:
                        sent[i][x] += 1
            good[a].append(correct/15)
            tokens[a].append(cost/15)
            scores[a].append([sum(gains[3*i:3*i+3])/3 for i in SLOTS])
    assert len(set(groups)) == 2256 and len(groups) == 2744
    values = {a: [sum(r)/5 for r in scores[a]] for a in arms}
    results = {a: dict(stats[a], accuracy=mean(average(groups, good[a])),
                       tokens=mean(average(groups, tokens[a])),
                       utility=mean(average(groups, values[a]))) for a in arms}
    effects, receivers = {}, {}
    confirm = True
    for a in 'VUFMNO':
        diff = [x-y for x, y in zip(values['A'], values[a])]
        by_task = {}
        for t, name in enumerate(lock['tasks']):
            subset = [k for k, v in enumerate(topics) if v == t]
            by_task[name] = mean(average([groups[k] for k in subset], [diff[k] for k in subset]))
        overall = interval(average(groups, diff), 1.96)
        risk = {model: interval(average(groups, [x[i]-y[i] for x, y in zip(scores['A'], scores[a])]), 2.58)
                for i, model in enumerate(lock['models'])}
        enough = overall['low'] > 10 and mean(diff) > 0
        protected = min(v['low'] for v in risk.values()) >= -10
        success = enough and protected
        status = ('pass' if success else 'fail') if confirm and a != 'O' else 'descriptive'
        effects[a] = dict(overall, micro=mean(diff), macro=mean(by_task.values()), by_task=by_task,
                          enough=enough, protected=protected, status=status)
        receivers[a] = risk
        confirm = confirm and success
    usage = Counter()
    for row in allocations:
        for cell in row:
            usage.update(cell)
    assert sum(usage.values()) == 41160 and sum(map(sum, sent)) == 82320
    return dict(groups=len(set(groups)), questions=len(groups), arms=results, effects=effects,
                receivers=receivers, admitted=admitted, usage=usage, allocations=allocations, sent=sent)


def rounded(x):
    if isinstance(x, (list, tuple)):
        return [rounded(y) for y in x]
    if isinstance(x, dict):
        return {k: rounded(y) for k, y in x.items()}
    return round(x, 7) if isinstance(x, float) else x


if __name__ == '__main__':
    assert __debug__ and sys.argv[1:] in ([], ['--write'])
    lock = read('inputs.json')
    data = read('panels.json')
    with (HERE/'decisions.csv').open() as f:
        rows = list(csv.DictReader(f))
    admitted = verify(data, lock, rows)
    summary = rounded(grade(data, lock, rows, admitted))
    if sys.argv[1:]:
        with (HERE/'summary.json').open('x', encoding='utf8', newline='\n') as f:
            f.write(json.dumps(summary, indent=2)+'\n')
    else:
        assert summary == read('summary.json')
    print('Verified 246960 allocations. Joint check against private majority', summary['effects']['V']['status'])
