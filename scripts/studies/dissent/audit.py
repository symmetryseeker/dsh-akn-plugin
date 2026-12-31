"""Independently check the 3,000 references, all vetoes and all panel choices."""
from collections import Counter, defaultdict
from itertools import combinations, permutations
from math import sqrt
from pathlib import Path
from statistics import mean, stdev
import csv
import json
import sys

HERE = Path(__file__).resolve().parent
ARMS = 'OMGCDRFH'
SLOTS = range(5)


def read(path):
    return json.loads((HERE/path).read_bytes())


def parts(seq):
    operators, gaps = [], [0]
    for token in seq:
        if token <= 4:
            operators.append(token)
            gaps.append(0)
        else:
            gaps[-1] += 1
    return operators, gaps


def reason(mode, task, seq):
    ops, gaps = parts(seq)
    limit = 6 if mode == 2 else 3
    if len(ops) not in (2, 3) or not 2 <= sum(gaps) <= limit:
        return 'syntax'
    if any(not 1 <= t <= 29 or (t > 4 and (t > 7) != (mode == 2)) for t in seq):
        return 'syntax'
    if mode == 2:
        rule = task[0]
        if ops != parts(rule)[0]:
            return 'operators'
        counts = Counter()
        for binding in task[1:]:
            counts.update(binding[1:]*rule.count(binding[0]))
        if counts != Counter(t for t in seq if t >= 8):
            return 'counts'
    else:
        if mode == 1 and seq not in task[:4]:
            return 'options'
        for example in (task if not mode else task[4:]):
            operators, lengths = parts(example)
            if ops != operators or any(y < x or y > x*2 for x, y in zip(gaps, lengths)):
                return 'segments'
    return 'possible'


def conservative(votes, possible):
    if possible[0]:
        return 0, 0
    valid = [i for i in [1, 2] if possible[i]]
    veto = int(len(valid) == 2 and votes[1] == votes[2])
    return veto, valid[0] if len(valid) == 1 else veto


def positions():
    for offset in (0, 5):
        for i in SLOTS:
            others = [x for x in SLOTS if x != i]
            for x, y in combinations(others, 2):
                yield 'common', (offset+i, offset+x, offset+y)
            if offset:
                yield 'private', (5+i, 10+i, 15+i)
                for x, y in permutations(others, 2):
                    yield 'mixed', (5+i, 10+x, 15+y)


PANELS = list(positions())


def verify(data, rows):
    groups = {}
    for split, size in [('valid', 485), ('test', 515)]:
        ids = [(mode, g) for mode, g, *_ in data[split]]
        groups[split] = {g for _, g in ids}
        assert len(groups[split]) == size and len(set(ids)) == len(ids) == size*3
        for mode, _, t, gold, cells in data[split]:
            assert mode in (0, 1, 2) and len(cells) == 20
            assert reason(mode, t, gold) == 'possible'
            same = {}
            for code, seq, hit, tokens in cells:
                assert hit in (0, 1) and hit == int(seq == gold)
                assert 0 <= code < 20 and tokens >= 0 and same.setdefault(code, seq) == seq
    assert not groups['test'] & groups['valid']
    wins = [[sum(cells[i][2] for m, _, _, _, cells in data['valid'] if m == mode)
             for i in range(10)] for mode in range(3)]
    assert wins == read('wins.json')
    conditions = Counter()
    for (mode, g, t, _, cells), row in zip(data['test'], rows, strict=True):
        assert mode == int(row['mode']) and g == int(row['group'])
        status = [reason(mode, t, c[1]) for c in cells]
        conditions.update(status)
        output = defaultdict(str)
        for kind, ids in PANELS:
            votes = [cells[j][0] for j in ids]
            ok = [status[j] == 'possible' for j in ids]
            veto, single = conservative(votes, ok)
            if kind != 'common':
                output[kind] += str(single)
                continue
            majority = int(votes[1] == votes[2] and votes[0] != votes[1])
            _, syntax = conservative(votes, [status[j] != 'syntax' for j in ids])
            order = sorted(range(3), key=lambda j: (-wins[mode][ids[j]], ids[j]))
            filtered = next((j for j in order if ok[j]), 0)
            expanded = 0 if ok[0] else filtered
            expected = [0, majority, veto, syntax, single, order[0], filtered, expanded]
            for arm, j in zip(ARMS, expected, strict=True):
                output[arm] += str(j)
        for k, expected in output.items():
            assert row[k] == expected, (mode, g, k)
    return conditions


def interval(xs):
    center = mean(xs)
    sd = stdev(xs)
    width = 1.96*sd/sqrt(len(xs))
    return dict(n=len(xs), delta=center, low=center-width, high=center+width, sd=sd)


class Report:
    def __init__(self):
        self.paired = defaultdict(Counter)
        self.totals = defaultdict(Counter)

    def add(self, group, arm, initial, final, tokens):
        gain, harm = int(final > initial), int(final < initial)
        score = 1000*gain-1500*harm-(0 if arm == 'O' else 2.25)
        bucket = self.totals[arm]
        bucket['n'] += 1
        bucket['gain'] += gain
        bucket['harm'] += harm
        bucket['correct'] += final
        bucket['tokens'] += tokens
        self.paired[group][arm] += score

    def panel(self, name):
        c = self.totals[name]
        return dict(n=c['n'], gain=c['gain'], harm=c['harm'], accuracy=c['correct']/c['n'],
                    utility=mean(self.scores(name)), tokens=c['tokens']/c['n'])

    def scores(self, name):
        assert len(self.paired) == 515
        per, r = divmod(self.totals[name]['n'], 515)
        assert r == 0
        return [v[name]/per for v in self.paired.values()]

    def compare(self, a, b):
        return interval([x-y for x, y in zip(self.scores(a), self.scores(b), strict=True)])

    def stats(self):
        return {a: self.panel(a) for a in self.totals}


def analyse(data, rows, lock):
    shared = Report()
    cohorts = [Report(), Report()]
    modes = [Report() for _ in range(3)]
    agents = [Report() for _ in range(10)]
    ledger = [Counter() for _ in modes]
    flows = [[Counter() for _ in agents] for _ in agents]
    for (mode, g, _, _, cells), row in zip(data['test'], rows, strict=True):
        n = Counter()
        for kind, ids in PANELS:
            i = ids[0]
            start = cells[i][2]
            cost = sum(cells[x][3] for x in ids)
            pos = n[kind]
            n[kind] += 1
            if kind == 'common':
                chosen = {a: ids[int(row[a][pos])] for a in ARMS}
                chosen_values = {a: cells[x][2] for a, x in chosen.items()}
                d, old = chosen['D'], chosen['G']
                h = chosen_values['D']
                events = ledger[mode]
                if d != old:
                    assert not start and old == i
                    events['single'] += 1
                    events['single_fix'] += h
                    if cells[ids[1]][0] == cells[i][0] or cells[ids[2]][0] == cells[i][0]:
                        events['against_two'] += 1
                        events['against_two_fix'] += h
                if not start and any(cells[x][2] for x in ids):
                    events['available'] += 1
                    events['missed'] += 1-h
                if start and not chosen_values['M'] and h:
                    events['saved'] += 1
                if not start and chosen_values['M'] and not h:
                    events['missed_majority'] += 1
                if not start and not chosen_values['M'] and h:
                    events['additional_fix'] += 1
                flows[i][d].update(selected=1, gain=int(h > start), harm=int(h < start))
                for a, final in chosen_values.items():
                    for report in [shared, modes[mode], cohorts[i//5], agents[i]]:
                        report.add(g, a, start, final, cells[i][3] if a == 'O' else cost)
            else:
                selected = ids[int(row[kind][pos])]
                for report in [shared, modes[mode], agents[i]]:
                    report.add(g, kind, start, cells[selected][2], cost)
    assert shared.totals['O']['n'] == shared.totals['mixed']['n'] == 92700
    assert shared.totals['private']['n'] == 7725
    primary = {a: shared.compare('D', a) for a in 'GMO'}
    safe = all(r.totals['D']['harm'] == 0 for r in agents)
    passed = safe and all(x['low'] > 10 for x in primary.values())
    secondary = {}
    eligible = passed
    for a, b in [('mixed', 'private'), ('D', 'C'), ('D', 'R'), ('D', 'F'), ('H', 'D')]:
        result = shared.compare(a, b)
        ok = result['low'] > 10
        result['status'] = ('pass' if ok else 'fail') if eligible else 'descriptive'
        secondary[a+'-'+b] = result
        eligible = eligible and ok
    for report, row in zip(modes, ledger):
        assert report.totals['D']['gain']-report.totals['G']['gain'] == row['single_fix']
        change = 1000*(row['additional_fix']-row['missed_majority']) + 1500*row['saved']
        assert abs(change/30900-report.compare('D', 'M')['delta']) < 1e-7
    return dict(passed=passed, safe=safe, arms=shared.stats(), primary=primary, secondary=secondary,
                cohorts=[r.stats() for r in cohorts], modes={name: dict(arms=r.stats(), events=events)
                    for name, r, events in zip(lock['modes'], modes, ledger)},
                agents={name: r.stats() for name, r in zip(lock['models'], agents)}, flows=flows)


def rounded(x):
    if isinstance(x, float):
        return round(x, 7)
    if isinstance(x, list):
        return [rounded(v) for v in x]
    if isinstance(x, dict):
        return {k: rounded(v) for k, v in x.items()}
    return x


if __name__ == '__main__':
    assert __debug__ and sys.argv[1:] in ([], ['--write'])
    data, lock = read('panels.json'), read('inputs.json')
    with (HERE/'choices.csv').open() as f:
        rows = list(csv.DictReader(f))
    checks = verify(data, rows)
    result = rounded(dict(analyse(data, rows, lock), checks=checks))
    if sys.argv[1:]:
        with (HERE/'summary.json').open('x', encoding='utf8', newline='\n') as f:
            f.write(json.dumps(result, indent=2)+'\n')
    else:
        assert result == read('summary.json')
    print('Verified 3000 references and 842025 selections. Joint pass', result['passed'])
