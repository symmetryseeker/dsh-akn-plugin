"""Independently fit the registered models, reconstruct choices and audit all ledgers."""
import csv
import hashlib
import io
import json
import math
import sys
from collections import Counter
from pathlib import Path
from statistics import mean, stdev

BASE = Path(__file__).resolve().parent
ARMS = 'LSVHKRMDA'
ORDER = 'HLKMRDVS'


def features(profiles, j, mode):
    rows = []
    for choice, strong, leads in profiles:
        raw, norm = leads[j]
        own = int(choice == j)
        row = [own, own*strong, raw/1000, norm/1000, int(norm > 0)]
        rows.append(row[:3] if mode == 'R' else row)
    if mode == 'M':
        return [1] + [sum(col)/math.sqrt(5) for col in zip(*rows)]
    return [1] + [x for row in rows for x in row]


def predict(w, x):
    return 1 / (1 + math.exp(-sum(a*b for a, b in zip(w, x))))


def fit(train, mode):
    examples = [(features(peers, j, mode), int(j == label))
                for peers, label in train for j in range(len(peers[0][2]))]
    # Refit from the released calibration ledger, without reading JS coefficients.
    w = [0.] * len(examples[0][0])
    for _ in range(240):
        grad = [0.] * len(w)
        for x, y in examples:
            err = predict(w, x) - y
            for i, value in enumerate(x):
                grad[i] += value * err
        w = [v - .2 * (grad[i]/len(examples) + (.005*v if i else 0)) for i, v in enumerate(w)]
    return w


def band(peer, mode):
    c, strong, gaps = peer
    return (strong, mode == 'K' and gaps[c][1] > 0)


def calibrate(train):
    best = max(range(5), key=lambda i: sum(p[i][0] == y for p, y in train))
    weights = {}
    for mode in 'HK':
        counts = Counter((i, band(p, mode), y == p[0]) for ps, y in train for i, p in enumerate(ps))
        weights[mode] = counts
    return best, weights, {a: fit(train, a) for a in 'AMR'}


def million(x):
    return math.floor(x*1_000_000 + .5)


def replay(peers, best, tables, models):
    local = [p[0] for p in peers]
    n = len(set(local))
    assert len(peers) == 5 and set(local) == set(range(n)) and 1 <= n <= 4
    assert all(len(p[2]) == n and p[1] in (0, 1) for p in peers)
    out = {'L': local, 'S': [local[best]]*5}
    for a in 'VHKAMRD':
        scores = [0]*n
        if a in 'VHK':
            for i, p in enumerate(peers):
                if a == 'V':
                    scores[p[0]] += 1
                else:
                    k = band(p, a)
                    good, bad = [tables[a][i, k, ok]+1 for ok in (True, False)]
                    scores[p[0]] += million(max(0, math.log(3*good/bad)))
        else:
            model = 'A' if a == 'D' else a
            scores = [million(predict(models[model], features(peers, j, model))) for j in range(n)]
        top = max(range(n), key=scores.__getitem__)
        result = []
        for own in local:
            take = scores[top] > scores[own]
            if a in 'HK':
                take = scores[top]-scores[own] > 405465
            if a in 'AMR':
                take = 2*scores[top]-3*scores[own] > 2000
            result.append(top if take else own)
        out[a] = result
    return out


def tally(rows, decisions, fitted):
    best = fitted[0]
    groups = []
    for g, block in enumerate(rows):
        ledger = [{a: Counter() for a in ARMS} for _ in range(5)]
        for t, (peers, label) in enumerate(block):
            predicted = replay(peers, *fitted)
            observed = next(decisions)
            assert (g, t) == (int(observed['group']), int(observed['position']))
            assert label == -1 or label in predicted['L']
            for a, selected in predicted.items():
                assert observed[a] == ''.join(map(str, selected)), (g, t, a)
                for i, (choice, own) in enumerate(zip(selected, predicted['L'])):
                    changed = int(choice != own)
                    good = int(changed and choice == label)
                    bad = int(changed and own == label)
                    reads = 0 if a == 'L' else int(i != best) if a == 'S' else 4
                    ledger[i][a].update(n=1, correct=int(choice == label), gain=good, loss=bad,
                                        changed=changed, reads=reads,
                                        utility=1000*good-1500*bad-changed-reads)
        groups.append(ledger)
    assert next(decisions, None) is None
    return groups


def total(records):
    result = Counter()
    for row in records:
        result.update(row)  # retain negative utilities
    return result


def aggregate(groups):
    return {a: [total(agent[a] for agent in group) for group in groups] for a in ARMS}


def macro(rows, key):
    return mean(row[key]/row['n'] for row in rows)


def describe(rows):
    r = total(rows)
    return dict(**r, micro_net=r['utility']/r['n'], macro_net=macro(rows, 'utility'),
                micro_pct=100*r['correct']/r['n'], macro_pct=100*macro(rows, 'correct'))


def summarize(groups, best):
    per_arm = aggregate(groups)
    overview = {a: describe(rows) for a, rows in per_arm.items()}
    by_receiver = [{a: describe([g[i][a] for g in groups]) for a in ARMS} for i in range(5)]
    gate, comparisons = True, {}
    for a in ORDER:
        differences = [(x['utility']-y['utility'])/x['n'] for x, y in zip(per_arm['A'], per_arm[a])]
        assert len(differences) == 132
        avg = mean(differences)
        radius = 1.98*stdev(differences)/math.sqrt(len(differences))
        micro = overview['A']['micro_net']-overview[a]['micro_net']
        lower, upper = avg-radius, avg+radius
        accepted = lower > 10 and micro > 0
        leave = [(sum(differences)-v)/(len(differences)-1) for v in differences]
        comparisons[a] = dict(delta=avg, lower=lower, upper=upper, micro=micro,
            wins=sum(d > 0 for d in differences), ties=differences.count(0),
            losses=sum(d < 0 for d in differences), leave_one_out=[min(leave), max(leave)],
            status=('pass' if accepted else 'stop') if gate else 'descriptive')
        gate = gate and accepted
    return dict(strongest=best, arms=overview, contrasts=comparisons, receivers=by_receiver)


def rounded(obj):
    if isinstance(obj, list):
        return [rounded(v) for v in obj]
    if isinstance(obj, dict):
        return {k: rounded(v) for k, v in obj.items()}
    return round(obj, 6) if isinstance(obj, float) else obj


def save(name, content):
    path = BASE/name
    if sys.argv[1:] == ['--write']:
        with path.open('x', encoding='utf8', newline='\n') as f:
            f.write(content)
    else:
        assert len(sys.argv) == 1 and path.read_text(encoding='utf8') == content, name


def run():
    frozen = json.loads((BASE/'inputs.json').read_text())
    for name, digest in frozen['files'].items():
        assert hashlib.sha256((BASE/name).read_text(encoding='utf8').encode()).hexdigest() == digest
    ledger = json.loads((BASE/'panels.json').read_text())
    for name in ['train', 'test']:
        assert list(map(len, ledger[name])) == frozen['groups'][name]['sizes']
    train = [row for block in ledger['train'] for row in block]
    fitted = calibrate(train)
    with (BASE/'decisions.csv').open(newline='') as f:
        results = tally(ledger['test'], csv.DictReader(f), fitted)
    out = io.StringIO()
    writer = csv.writer(out, lineterminator='\n')
    fields = ['n','correct','gain','loss','changed','reads','utility']
    writer.writerow(['group','receiver','arm',*fields])
    for g, group in enumerate(results):
        for i, selected in enumerate(group):
            for a, row in selected.items():
                assert row['correct'] == selected['L']['correct']+row['gain']-row['loss']
                writer.writerow([g, i, a, *(row[k] for k in fields)])
    report = rounded(summarize(results, fitted[0]))
    assert all(row['n'] == 35570 for row in report['arms'].values())
    save('groups.csv', out.getvalue())
    save('summary.json', json.dumps(report, indent=2)+'\n')
    print('Independent refit and all 320,130 choices verified.', report['contrasts']['H'])


if __name__ == '__main__':
    run()
