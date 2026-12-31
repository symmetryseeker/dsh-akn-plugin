"""Independent exact prefix replay from the stripped public ledger. No TypeScript imports."""
import csv
import json
import math
import sys
from collections import Counter
from fractions import Fraction as Q
from statistics import mean
from prepare import HERE, digest, require, sha


def replay_edge(row, n):
    require(len(row['stream']) == 2*n and n % 4 == 0, 'incomplete batch')
    # Decode from scratch. Rebuild each posterior from the eligible prefix, without a queue.
    stream = [(int(a, 16), int(b)) for a, b in zip(row['stream'][::2], row['stream'][1::2])]
    require(all(0 <= b <= 3 for _, b in stream), 'bad outcome')
    prior = row['prior']
    require(len(prior) == 16 and all(0 <= g+l <= m and min(g, l) >= 0 for m, g, l in prior), 'bad prior')
    totals = Counter(n=n, local_ok=sum(y // 2 for _, y in stream), updates=max(0, n//4 - 2))
    path = '|'
    reward = (0, 1000, -1500, 0)
    for start in range(0, n, 4):
        batch = stream[start:start+4]
        # At batch t, only slots 0 of batches 0..t-2 have arrived.
        past = stream[:max(0, start-4):4]

        def choose(feedback):
            def score(slot):
                cell = batch[slot][0]
                m, g, l = prior[cell]
                seen = [y for key, y in feedback if key == cell]
                return Q(1000*g - 1500*l + sum(reward[y] for y in seen), m + 8 + len(seen))
            return max((1, 2, 3), key=score)

        f, a = choose([]), choose(past)
        path += str(f) + str(a)
        for name, slot in (('fixed', f), ('adaptive', a)):
            labels = [batch[0][1], batch[slot][1]]
            totals[name+'_gain'] += labels.count(1)
            totals[name+'_loss'] += labels.count(2)
        values = [reward[y] for _, y in batch]
        totals.update(switches=int(f != a), better=int(values[a] > values[f]),
                      worse=int(values[a] < values[f]), ceiling=max(values[1:]) - values[f])
    for name in ['fixed', 'adaptive']:
        totals[name+'_net'] = (1000*totals[name+'_gain'] - 1500*totals[name+'_loss']
                               - n//2 - (totals['updates'] if name == 'adaptive' else 0))
    return totals, path


def recompute():
    lock = json.loads((HERE/'inputs.json').read_text())['roster']
    ledger = [json.loads(s) for s in (HERE/'ledger.jsonl').read_text().splitlines()]
    require(digest(ledger) == 'fb8e43127aba5805abe7f7c103b978bb9afe74d564711a49a00ea2bfd3f0df85', 'ledger changed')
    require(len(ledger) == 130 and sum(n for r in ledger for n, _, _ in r['prior']) == 28215, 'roster mismatch')
    with (HERE/'pools.csv').open(newline='') as src:
        exported = list(csv.DictReader(src))
    require(len(exported) == len(lock['sizes']) == 65, 'pool mismatch')
    pools = []
    for i, sizes in enumerate(lock['sizes']):
        counts = Counter()
        trace = ''
        for side, n in enumerate(sizes):
            row = ledger[2*i+side]
            require((row['pool'], row['side']) == (i, side), 'edge mismatch')
            result, choices = replay_edge(row, n)
            trace += choices
            counts.update(result)
        expected = {k: str(v) for k, v in counts.items()}
        expected.update(pool=str(i), targets_sha256=sha(trace.encode()))
        require(expected == exported[i], 'allocation or accounting mismatch in pool ' + str(i))
        pools.append(counts)
    return pools


def summarize(pools):
    totals = Counter()
    for r in pools:
        totals.update(r)
    n = totals['n']
    require(n == 20284, 'wrong test size')
    for name in ['local', 'fixed', 'adaptive']:
        totals[name+'_correct'] = totals['local_ok'] + totals[name+'_gain'] - totals[name+'_loss']
    changes = [Q(r['adaptive_net']-r['fixed_net'], r['n']) for r in pools]
    ceilings = [Q(r['ceiling'], r['n']) for r in pools]
    k = sum(d > 10 for d in changes)
    lower = max(0, k/65 - math.sqrt(math.log(20)/130))
    average = mean(changes)
    omitted = [(sum(changes) - d)/64 for d in changes]
    require(all(d <= c for d, c in zip(changes, ceilings)), 'bound failed')
    return {
        'pools': len(pools), 'above_10': k, 'win_lower_95': round(lower, 8),
        'pass': lower > .5 and average > 10 and min(omitted) > 0,
        'positive': sum(d > 0 for d in changes), 'negative': sum(d < 0 for d in changes),
        'mean_delta': round(float(average), 6),
        'leave_one_out': [round(float(f(omitted)), 6) for f in (min, max)],
        'mean_ceiling': round(float(mean(ceilings)), 6),
        'per_pool_mean': {key: round(float(mean(Q(r[key], r['n']) for r in pools)), 6)
                          for key in ('fixed_net', 'adaptive_net', 'updates')},
        'messages_per_policy': n//2, 'batches': n//4, 'totals': dict(totals),
        'at_least_43_power': {str(p): round(sum(math.comb(65,j)*p**j*(1-p)**(65-j) for j in range(43,66)), 8)
                                 for p in (.70, .75)},
    }


if __name__ == '__main__':
    summary = summarize(recompute())
    path = HERE/'summary.json'
    if sys.argv[1:] == ['--write']:
        with path.open('x', encoding='ascii') as out:
            out.write(json.dumps(summary, indent=2, sort_keys=True) + '\n')
    else:
        require(len(sys.argv) == 1 and summary == json.loads(path.read_text()), 'summary mismatch')
    print(json.dumps(summary, sort_keys=True))
