"""Independent nearest-neighbor decisions and four-offer selections."""
import json
from itertools import combinations_with_replacement as combinations
from inputs import HERE, digest, SIZES
from verify import pick

NODES = range(4)
DIVERSE = (0,1,2,3)
OPTIONS = [sorted([s for s in combinations(NODES,4) if r in s],
                  key=lambda s:(s!=DIVERSE,-s.count(r),s)) for r in NODES]


def read(path):
    return json.loads(path.read_bytes())


def locked(folder, key):
    raw = (folder/(key+'.json')).read_bytes().replace(b'\r\n',b'\n')
    assert digest(raw) == read(HERE/'lock.json')[key]
    return json.loads(raw)


def choose(forecast, r, q, sources):
    return pick(forecast, r, [4*x+(q+i)%4 for i,x in enumerate(sources)])


def decisions(folder):
    history = locked(folder,'calibration')
    choices = locked(folder,'choices')
    lock = read(HERE/'lock.json')
    assert len(history)==242 and len(choices)==900
    assert len(set(h['name'] for h in history+choices))==1142
    assert all(h['scope']=='aen98/classical/v1' for h in history+choices)
    assert all(len(h['features'])==7 for h in history+choices)
    assert all(len(h['loss'])==4 and all(len(v)==20 for v in h['loss']) for h in history)
    def totals(rows):
        return [[sum(h['loss'][r][k] for h in rows) for k in range(20)] for r in NODES]
    prior = totals(history)
    leader = min(NODES,key=lambda r:prior[r][OPTIONS[r].index((r,)*4)])
    def best(scores):
        return [OPTIONS[r][row.index(min(row))] for r,row in enumerate(scores)]
    def encode(alloc):
        return [''.join(map(str,s)) for s in alloc]
    fixed = best(prior)
    assert lock['leader']==leader and lock['fixed']==encode(fixed)
    counts = {(n,m):0 for n in SIZES for m in SIZES}
    for c in choices:
        assert c['name'].startswith('gen/')
        x,y = c['features'][:2]
        assert x%10==y%10==0
        counts[x//10,y//10] += 1
        def match(d):
            def key(h):
                return sum(abs(a-b) for a,b in zip(c['features'][:d],h['features'])),h['name']
            local = totals(sorted(history,key=key)[:16])
            return best([[242*a+4*b for a,b in zip(group,p)] for group,p in zip(local,prior)])
        context,size = match(7),match(3)
        assert c['context']==encode(context) and c['size']==encode(size)
        f = c['forecast']
        assert len(f)==16 and min(f)>0
        expected = []
        for r in NODES:
            for q in NODES:
                ids = [choose(f,r,q,s) for s in [context[r],DIVERSE,fixed[r],size[r]]]
                expected.append(ids+[choose(f,t,q,(t,)*4) for t in [leader,r]])
        assert expected==c['rows']
    assert set(counts.values())=={25}
    return history,choices


if __name__=='__main__':
    decisions(HERE)
    print('Validated 900 allocations and 86,400 selections against the public lock')
