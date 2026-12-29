"""One-shot paired test. Quarter-unit sums of bounded integers are exact in binary64."""
from collections import Counter
import gzip
import json
from math import comb
from random import Random
import sys
from split import HERE, ROOT, N, TEST, digest, seal

KEYS = ('D','O','B','T','S','K')
WIDTH = 16*TEST
FIELDS = ('correct','fixes','harms','changes','peers','value')


def compare(pools):
    rng = Random(5201)
    draws = [bytes(rng.randrange(N) for _ in range(N)) for _ in range(20000)]
    out = {}
    for k in KEYS[1:]:
        # Difference from expected B can be a multiple of 0.25.
        raw = [v['D']-v[k] for v in pools]
        above = sum(x > WIDTH*10 for x in raw)
        boot = sorted(sum(raw[j] for j in draw)/(N*WIDTH) for draw in draws)
        out[k] = dict(mean=sum(raw)/(N*WIDTH), above10=above, positive=sum(x>0 for x in raw),
                      negative=sum(x<0 for x in raw), interval=[boot[499],boot[19499]],
                      minLeaveOne=(sum(raw)-max(raw))/((N-1)*WIDTH),
                      p=sum(comb(N,j) for j in range(above,N+1))/2**N)
    level = 0
    for i,k in enumerate(sorted(KEYS[2:], key=lambda k:out[k]['p'])):
        level = min(1, max(level, (4-i)*out[k]['p']))
        out[k]['holm'] = level
    for row in out.values():
        row['met'] = row['mean']>10 and row['minLeaveOne']>0 and row.get('holm',row['p'])<=.05
    return out


def mark(p, z, answer, peer):
    fixed = int(z==answer!=p)
    harmed = int(p==answer!=z)
    changed = int(z!=p)
    return (int(z==answer), fixed, harmed, changed, int(peer),
            1000*fixed - 1500*harmed - 10*changed - int(peer))


def evaluate(pred, nearest, target):
    assert len(pred)==N*WIDTH*7 and min(pred)>=1 and max(pred)<=7
    assert len(nearest)==N*4*TEST*6 and max(nearest)<24
    assert len(target)==N*4*TEST and min(target)>=1 and max(target)<=7
    totals = {k:Counter() for k in KEYS}
    algorithms = [Counter() for _ in range(4)]
    domains = [Counter(),Counter()]
    initial, winners, pools = 0, [], []
    for pool in range(N):
        order = sorted(range(4),key=lambda i:digest(f'aen52/assign/{pool}/{i}'.encode()))
        sums = Counter()
        for a,owner in enumerate(order):
            batch = []
            for j in range(4*TEST):
                q = pool*4*TEST+j
                offset = ((pool*4+a)*4*TEST+j)*7
                p,*answers = pred[offset:offset+7]
                neighbors = nearest[6*q:6*q+6]
                assert len(set(neighbors))==6
                remote = [i!=owner for i in range(4)]+[True,any(h//6!=owner for h in neighbors)]
                initial += int(p==target[q])
                batch.append([mark(p,z,target[q],r) for z,r in zip(answers,remote)])
            # O chooses once over the entire test batch, never per query.
            best = max(range(5),key=lambda k:sum(row[k][-1] for row in batch))
            winners.append(best)
            for j,row in enumerate(batch):
                region = j//TEST
                b = tuple(sum(v)/4 for v in zip(*row[:4]))
                chosen = (row[region],row[best],b,row[owner],row[4],row[5])
                for k,record in zip(KEYS,chosen):
                    totals[k].update(dict(zip(FIELDS,record)))
                    sums[k] += record[-1]
                    domains[int(region!=owner)][k] += record[-1]
                    algorithms[a][k] += record[-1]
        assert sums['O'] >= max(sums[k] for k in ('T','S','B'))
        pools.append(dict(sums))
    for r in totals.values():
        assert r['correct']==initial+r['fixes']-r['harms']
        assert r['value']==1000*r['fixes']-1500*r['harms']-10*r['changes']-r['peers']
    assert totals['D']['peers']==totals['B']['peers']==N*WIDTH*3//4
    return dict(tests=compare(pools),initial=initial,totals=totals,algorithms=algorithms,
                home=domains[0],away=domains[1],oracle=winners,pools=pools)


def main():
    lock = json.loads((HERE/'lock.json').read_bytes())
    for k in ('inputs.json','exchange.json','pred.gz','nearest.gz'):
        assert digest((HERE/k).read_bytes())==lock[k]
    spec = json.loads((HERE/'inputs.json').read_bytes())
    def read(name):
        return gzip.decompress((HERE/name).read_bytes())
    release = '--release' in sys.argv
    if release:
        assert all(not (HERE/k).exists() for k in ('labels.gz','results.json'))
    target = (ROOT/'target.bin').read_bytes() if release else read('labels.gz')
    assert digest(target)==spec['targetSHA256']
    results = evaluate(read('pred.gz'),read('nearest.gz'),target)
    if release:
        with (HERE/'labels.gz').open('xb') as out:
            out.write(gzip.compress(target,mtime=0))
    seal('results.json',results,'--release')
    for k,v in results['tests'].items():
        print('D-'+k,v)


if __name__ == '__main__':
    main()
