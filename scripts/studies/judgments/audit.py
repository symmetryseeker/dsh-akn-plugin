"""Independent Python audit of the locked five-model replay. Only uses the standard library."""
import csv
import json
import math
import sys
from collections import Counter
from fractions import Fraction
from statistics import mean
from prepare import HERE, check, dump, sha

ARMS = 'LSVWHFNA'
MODELS = range(5)


def patterns(row):
    k, votes, strong, fallback, gold = row
    check(2 <= k <= 10 and len(votes) == 5 and 0 <= strong < 32 and 0 <= fallback < 32, 'invalid partitions')
    check(not (strong & fallback) and list(dict.fromkeys(votes)) == list(range(max(votes)+1)), 'bad masks')
    check(max(votes) < k and (gold == -1 or gold in votes), 'bad key')
    for choice, size in sorted(Counter(votes).items()):
        supporters = tuple(i for i in MODELS if votes[i] == choice)
        direct = tuple(i for i in supporters if strong & (1 << i))
        last = max((votes.count(x) for x in set(votes) if x != choice), default=0)
        yield choice, ((size, last), (supporters, last), (supporters, last, direct))


def observe(counter, row):
    for c, keys in patterns(row):
        for group in keys:
            counter[group, 'n'] += 1
            counter[group, 'hit'] += int(row[4] == c)


def rounded(x):
    return math.floor(1e6*x + .5)


def scores(row, history):
    out = []
    for _, (a,b,c) in patterns(row):
        p = (1+history[a,'hit'])/(2+history[a,'n'])
        p = (history[b,'hit']+20*p)/(history[b,'n']+20)
        p = (history[c,'hit']+12*p)/(history[c,'n']+12)
        out.append(rounded(p))
    return out


def rank(values, local, guard=False, margin=0):
    best = max(range(len(values)), key=values.__getitem__)
    if values[best]-values[local] <= margin:
        return local
    if guard and (values[best] < 200000 or values[best] <= 1.5*values[local]+1000):
        return local
    return best


def audit():
    archive = (HERE/'partitions.json').read_text()
    check(sha(archive.encode()) == '467e7619233f8c66b5d82c1417602dfa88f511352710f440838fe8c95568a146', 'changed inputs')
    ledger = json.loads(archive)
    training = ledger['calibration']
    meta = json.loads((HERE/'inputs.json').read_text())['data']
    check(len(training) == meta['train'] and set(ledger['heldout']) == set(meta['counts']), 'roster')
    fixed = Counter()
    likelihood = Counter()
    for row in training:
        observe(fixed, row)
        for i, v in enumerate(row[1]):
            likelihood[i, bool(row[2] & (1 << i)), v == row[4]] += 1
    strongest = max(MODELS, key=lambda i: sum(row[1][i] == row[4] for row in training))
    with (HERE/'pools.csv').open(newline='') as f:
        csv_rows = list(csv.DictReader(f))
    check(len(csv_rows) == 35*5*8, 'row count')
    rows = {(r['source'], int(r['receiver']), r['arm']): r for r in csv_rows}
    results = {}
    guesses = [0]*5
    accounting = {key: Counter(n=0, gain=0, loss=0, changed=0)
                  for key in ('receiver_fallback','peer_only_fallback','none')}
    for source, stream in ledger['heldout'].items():
        check(len(stream) == meta['counts'][source], 'wrong split')
        traces = {(i, a): [] for i in MODELS for a in ARMS}
        updated = fixed.copy()
        # Only the already authorized prefix may enter this source's table.
        probes = list(range(0, len(stream), 4))
        plan = {t+8: t for t in probes if t+8 < len(stream)}
        for t, row in enumerate(stream):
            if t in plan:
                observe(updated, stream[plan[t]])
            k, votes, flags, fallback, _ = row
            v = [votes.count(c) for c in range(max(votes)+1)]
            weights = [0]*len(v)
            for i in MODELS:
                guesses[i] += int(bool(fallback & (1 << i)))
                strong = bool(flags & (1 << i))
                ratio = (k-1)*(1+likelihood[i,strong,True])/(1+likelihood[i,strong,False])
                weights[votes[i]] += rounded(max(0, math.log(ratio)))
            frozen, learned = scores(row, fixed), scores(row, updated)
            for i, own in enumerate(votes):
                choices = [own, votes[strongest], rank(v,own), rank(weights,own),
                           rank(weights,own,margin=405465), rank(frozen,own,True),
                           rank(learned,own), rank(learned,own,True)]
                for arm, x in zip(ARMS,choices):
                    traces[i,arm].append(x)
        for (i, arm), path in traces.items():
            correct = gain = loss = changed = 0
            for x, row in zip(path, stream):
                local, label = row[1][i], row[4]
                # Post-test reconciliation only. No new score, fit, decision or test.
                if arm == 'A':
                    kind = 'receiver_fallback' if (row[3] >> i) & 1 else 'peer_only_fallback' if row[3] else 'none'
                    accounting[kind].update(n=1, gain=int(x == label != local), loss=int(local == label != x),
                                            changed=int(local != x))
                correct += x == label
                gain += x == label != local
                loss += local == label != x
                changed += x != local
            reads, audits = (0,0) if arm in 'LS' else (4*len(stream), len(probes))
            updates = len(plan) if arm in 'NA' else 0
            net = gain*1000-loss*1500-reads-audits-updates-changed
            r = dict(n=len(path), correct=correct, gain=gain, loss=loss, changed=changed, reads=reads,
                     audits=audits, updates=updates, net=net)
            key = source, i, arm
            expected = dict(source=source, receiver=str(i), arm=arm,
                            choices_sha256=sha(''.join(map(str, path)).encode()))
            expected.update({k:str(v) for k,v in r.items()})
            check(expected == rows[key], f'trajectory mismatch {key}')
            results[key] = Counter(r)
    return results, meta['counts'], strongest, guesses, accounting


def aggregate(rows, sources, receivers, arm):
    total = Counter()
    for s in sources:
        for i in receivers:
            total.update(rows[s,i,arm])
    total['accuracy_pct'] = round(100*total['correct']/total['n'],5)
    total['mean_net'] = round(float(mean(source_net(rows,s,receivers,arm) for s in sources)),6)
    return dict(total)


def source_net(rows, s, receivers, arm):
    return mean(Fraction(rows[s,i,arm]['net'],rows[s,i,arm]['n']) for i in receivers)


def contrast(rows, sources, receivers, control):
    deltas = [source_net(rows,s,receivers,'A')-source_net(rows,s,receivers,control) for s in sources]
    n = len(sources)
    k = sum(d > 10 for d in deltas)
    lower = max(0, k/n - math.sqrt(math.log(12/.05)/(2*n)))
    bound = min(1,12*math.exp(-2*n*max(k/n-.5,0)**2))
    drop = [(sum(deltas)-d)/(n-1) for d in deltas]
    return dict(delta=round(float(mean(deltas)),6), over10=k, negative=sum(d<0 for d in deltas),
                lower=round(lower,7), p_bound=float(f'{bound:.7g}'),
                leave_out=[round(float(f(drop)),6) for f in (min,max)],
                passed=lower>.5 and mean(deltas)>10 and min(drop)>0)


def summarize():
    rows, sources, top, guesses, accounting = audit()
    tests = {a:contrast(rows,sources,MODELS,a) for a in ARMS[:-1]}
    tests.update({str(i):contrast(rows,sources,[i],'L') for i in MODELS})
    summary = {arm:aggregate(rows,sources,MODELS,arm) for arm in ARMS}
    for column in ('n','gain','loss','changed'):
        check(sum(r[column] for r in accounting.values()) == summary['A'][column], 'fallback counts')
    models = [{arm:aggregate(rows,sources,[i],arm) for arm in 'LA'} for i in MODELS]
    families = {f:{arm:aggregate(rows,[s for s in sources if s.startswith(f+'-')],MODELS,arm) for arm in ARMS}
                for f in ['stemez','scibench','theoremQA']}
    return dict(contrasts=tests, arms=summary, models=models, families=families, strongest=top,
                fallback=guesses), accounting


if __name__ == '__main__':
    data, breakdown = summarize()
    output = HERE/'summary.json'
    if sys.argv[1:] == ['--write']:
        dump(output, data)
    else:
        check(sys.argv[1:] in ([], ['--accounting']) and data == json.loads(output.read_text()), 'summary mismatch')
    counts = HERE/'fallback-counts.json'
    if sys.argv[1:] in (['--accounting'], ['--write']):
        dump(counts, breakdown)
    check(breakdown == json.loads(counts.read_text()), 'accounting mismatch')
    print('All 1400 trajectories and 12 corrected comparisons verified.')
    for key, r in data['contrasts'].items():
        print(key, r['delta'], r['over10'], r['p_bound'], r['passed'])
