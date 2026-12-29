"""Score once. Each dataset, including its 36 coupled receiver/state combinations, is a unit."""
from collections import Counter
from functools import lru_cache
import gzip
import json
from math import comb, fsum
from random import Random
import sys
from bounds import columns, WIDTH, STATES
from panel import HERE, ROOT, hashof, seal

ARMS='GKQMWT'
N=23


@lru_cache(None)
def mark(p,z,y,network):
    fix=int(p!=y==z)
    harm=int(p==y!=z)
    change=int(p!=z)
    return (int(z==y),fix,harm,change,1000*fix-1500*harm-10*change-network)


def weights(condition):
    out={k:Counter() for k in ARMS}
    for h,c,w in STATES:
        if condition is not None and (h==c)!=condition:
            continue
        idx=17+12*(3*c+h)
        for k,b in zip('GKQWT',[idx,2+c,8+3*c+h,5+c,1]):
            out[k][b]+=12*w
        for b in range(idx,idx+12):
            out['M'][b]+=w
    assert all(sum(v.values())=={None:288,True:216,False:72}[condition] for v in out.values())
    return {k:list(v.items()) for k,v in out.items()}


def one(block,truth,limit):
    n=len(truth)
    # Reuse the same decision statistics for all three marginal weight vectors.
    regimes=[weights(x) for x in (True,False)]
    cols=[[[0]*5 for _ in range(WIDTH)] for _ in range(4)]
    start=0
    for a in range(4):
        for j,y in enumerate(truth):
            pos=(a*n+j)*WIDTH
            p=block[pos]
            start+=p==y
            for b in range(1,WIDTH):
                r=mark(p,block[pos+b],y,int(b!=1))
                acc=cols[a][b]
                for u in range(5):
                    acc[u]+=r[u]
    def aggregate(w,algs,u):
        return {k:sum(cols[a][b][u]*v for b,v in w[k] for a in algs) for k in ARMS}
    full=weights(None)
    algs=[aggregate(full,[a],4) for a in range(4)]
    stats={f:aggregate(full,range(4),u)
           for u,f in enumerate(('correct','fixes','harms','changes','value'))}
    stay,switch=[aggregate(w,range(4),4) for w in regimes]
    for k in ARMS:
        assert stay[k]+switch[k]==stats['value'][k]==sum(v[k] for v in algs)
        assert stats['correct'][k]==288*start+stats['fixes'][k]-stats['harms'][k]
    delta=stats['value']['G']-stats['value']['K']
    assert 12*limit['low']<=delta<=12*limit['high']
    return dict(n=n,initial=start,metrics=stats,algorithms=algs,stay=stay,switch=switch)


def compare(tasks):
    rng=Random(5401)
    draws=[bytes(rng.randrange(N) for _ in range(N)) for _ in range(20000)]
    tests={}
    for k in ARMS[1:]:
        pairs=[(v['metrics']['value']['G']-v['metrics']['value'][k],1152*v['n'])
               for v in tasks.values()]
        above=sum(x>10*n for x,n in pairs)
        xs=[x/n for x,n in pairs]
        boot=sorted(fsum(xs[j] for j in b)/N for b in draws)
        tests[k]=dict(mean=fsum(xs)/N,positive=sum(x>0 for x in xs),negative=sum(x<0 for x in xs),
                      above10=above,interval=[boot[499],boot[19499]],
                      minLeaveOne=(fsum(xs)-max(xs))/(N-1),
                      p=sum(comb(N,j) for j in range(above,N+1))/2**N)
    level=0
    for i,k in enumerate(sorted(ARMS[2:],key=lambda a:tests[a]['p'])):
        level=min(1,max(level,(4-i)*tests[k]['p']))
        tests[k]['holm']=level
    for t in tests.values():
        t['met']=t['mean']>10 and t['minLeaveOne']>0 and t.get('holm',t['p'])<=.05
    return tests


def main():
    lock=json.loads((HERE/'lock.json').read_bytes())
    for name in ('inputs.json','exchange.json','pred.gz','messages.gz','routes.json','limits.json'):
        assert hashof((HERE/name).read_bytes())==lock[name]
    limits=json.loads((HERE/'limits.json').read_bytes())
    meta=json.loads((HERE/'inputs.json').read_bytes())
    release='--release' in sys.argv
    if release:
        assert all(not (HERE/k).exists() for k in ('labels.gz','results.json'))
    truth=(ROOT/'targets.bin').read_bytes() if release else gzip.decompress((HERE/'labels.gz').read_bytes())
    assert hashof(truth)==meta['truth']
    tasks={}
    start=0
    for name,spec,block in columns():
        n=spec['unique']
        labels=truth[start:start+n]
        assert len(labels)==n and max(labels)<len(spec['labels'])
        tasks[name]=one(block,labels,limits[name])
        start+=n
    assert start==len(truth) and len(tasks)==N
    result=dict(tests=compare(tasks),tasks=tasks)
    if release:
        with (HERE/'labels.gz').open('xb') as f:
            f.write(gzip.compress(truth,mtime=0))
    seal('results.json',result,'--release')
    for k,v in result['tests'].items():
        print('G-'+k,v)


if __name__=='__main__':
    main()
