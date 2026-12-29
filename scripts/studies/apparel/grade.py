"""One locked decision per receiver, paired utility totals per pool, no numpy."""
from collections import Counter
from fractions import Fraction
from math import comb
from random import Random
import gzip
import json
import sys
from routing import POLICIES, route
from split import HERE, ROOT, digest, seal

N = 100
WIDTH = 320


def assess(raw, draws):
    # Raw entries are integer sums over a pool. Divide only for reporting.
    assert len(raw) == N
    k = sum(x > WIDTH*10 for x in raw)
    p = Fraction(sum(comb(N, j) for j in range(k, N+1)), 2**N)
    boot = sorted(sum(raw[i] for i in trial) for trial in draws)
    total = sum(raw)
    return dict(mean=total/(N*WIDTH), above10=k, positive=sum(x > 0 for x in raw),
                negative=sum(x < 0 for x in raw), p=float(p),
                interval=[boot[i]/(N*WIDTH) for i in (499, 19499)],
                minLeaveOne=(total-max(raw))/((N-1)*WIDTH))


def compare(pools):
    rng = Random(5101)
    # Identical bootstrap draws for each contrast, equivalent to resetting each time.
    draws = [bytes(rng.randrange(N) for _ in range(N)) for _ in range(20000)]
    tests = {key: assess([r['G']-r[key] for r in pools], draws) for key in POLICIES[1:]}
    level = 0
    for i, key in enumerate(sorted(POLICIES[2:], key=lambda k: tests[k]['p'])):
        level = min(1, max(level, (5-i)*tests[key]['p']))
        tests[key]['holm'] = level
    for v in tests.values():
        v['met'] = v['mean'] > 10 and v['minLeaveOne'] > 0 and v.get('holm', v['p']) <= .05
    return tests


def record(triples, y, mask):
    correct = fixes = harms = changes = peers = 0
    for j, ((p, t, s), answer) in enumerate(zip(triples, y)):
        peer = mask >> (j//20) & 1
        z = s if peer else t
        correct += z == answer
        fixes += p != answer == z
        harms += p == answer != z
        changes += p != z
        peers += peer
    value = fixes*1000 - harms*1500 - changes*10 - peers
    return dict(correct=correct, fixes=fixes, harms=harms, changes=changes, peers=peers, value=value)


def evaluate(test, targets, routes):
    assert len(routes) == 400 and len(test) == 3*WIDTH*N and len(targets) == 80*N
    assert max(test) < 10 and max(targets) < 10
    totals = {k: Counter() for k in POLICIES}
    algorithms = [Counter() for _ in range(4)]
    audit = Counter()
    pools = []
    for i in range(N):
        sums = Counter()
        queried = set()
        truth = targets[i*80:i*80+80]
        for a in range(4):
            j = 4*i+a
            r = routes[j]
            queried.update(r['asked'])
            audit['queries'] += len(r['asked'])
            audit['informative'] += r['disagreements']
            rows = list(zip(*[iter(test[j*240:j*240+240])]*3))
            p_correct = sum(row[0] == y for row, y in zip(rows, truth))
            audit['initialCorrect'] += p_correct
            stats = {}
            for key, mask in zip(POLICIES, r['masks']):
                data = record(rows, truth, mask)
                assert p_correct + data['fixes'] - data['harms'] == data['correct']
                totals[key].update(data)
                stats[key] = data['value']
            sums.update(stats)
            algorithms[a].update(stats)
            if r['passed']:
                audit['passed'] += 1
                transported = stats['G']-max(stats['T'], stats['S']) > 10*80
                audit['transported'] += transported
        audit['uniqueQueries'] += len(queried)
        pools.append(dict(sums))
    return dict(tests=compare(pools), totals=totals, audit=audit, algorithms=algorithms, pools=pools)


def main():
    lock = json.loads((HERE/'lock.json').read_bytes())
    for name in ('cal.gz', 'test.gz', 'inputs.json', 'exchange.json', 'routes.json'):
        assert digest((HERE/name).read_bytes()) == lock[name]
    spec = json.loads((HERE/'inputs.json').read_bytes())
    routes = json.loads((HERE/'routes.json').read_bytes())
    cal = gzip.decompress((HERE/'cal.gz').read_bytes())
    assert len(cal) == 400*512 and max(cal) < 10
    assert routes == [route(cal[j:j+512]) for j in range(0, len(cal), 512)]
    for j in range(400):
        start = (j//4)*2048
        assert cal[j*512+3:(j+1)*512:4] == cal[start+3:start+512:4]
    test = gzip.decompress((HERE/'test.gz').read_bytes())
    release = '--release' in sys.argv
    path = HERE/'labels.gz'
    truth = (ROOT/'target.bin').read_bytes() if release else gzip.decompress(path.read_bytes())
    assert digest(truth) == spec['targetSHA256']
    if release:
        assert not path.exists() and not (HERE/'results.json').exists()
    results = evaluate(test, truth, routes)
    if release:
        with path.open('xb') as output:
            output.write(gzip.compress(truth, mtime=0))
    seal(HERE/'results.json', results, '--release')
    print(results['tests'])
    print(results['totals'])
    print(results['audit'])


if __name__ == '__main__':
    main()
