"""One preregistered opening. Default mode rechecks released targets only."""
from random import Random
import sys
from ledger57 import HERE,WORK,N,Q,WIDTH,UNIT,COL,COMPARE,read,blocks,check,sha
from audit57 import lock
from grade56 import assess,holm
import grade56

assert (N,UNIT)==(grade56.N,grade56.UNIT)


def empty():
    return dict.fromkeys(COL,0)


def score(truth):
    limits=read('limits.json')
    datasets={}
    start=0
    for name,i,b,m in blocks():
        if i==0:
            datasets[name]=dict(pools=[],algorithms=[empty() for _ in range(4)],
                metrics={k:empty() for k in ('correct','fixes','harms','changes','peers','value')})
        row=datasets[name]
        metric=row['metrics']
        y=truth[start:start+Q]
        assert len(y)==Q and max(y)<m
        start+=Q
        totals=empty()
        for a in range(4):
            for j,t in enumerate(y):
                off=(a*Q+j)*WIDTH
                p=b[off]
                for c in range(3):
                    for k,base in COL.items():
                        z=b[off+base+(c if base>=3 else 0)]
                        fix=int(p!=t==z)
                        harm=int(z!=t==p)
                        change=int(z!=p)
                        peer=int(k not in 'PT')
                        value=1000*fix-1500*harm-10*change-peer
                        for key,v in zip(metric,(int(z==t),fix,harm,change,peer,value)):
                            metric[key][k]+=v
                        totals[k]+=value
                        row['algorithms'][a][k]+=value
        lim=limits[name][i]
        assert lim['low']<=totals['I']-totals['B']<=lim['high']
        row['pools'].append(totals)
    assert start==len(truth)==2*N*Q
    rng=Random(5701)
    draws=[bytes(rng.randrange(N) for _ in range(N)) for _ in range(20000)]
    primary,secondary=[],[]
    for row in datasets.values():
        metric=row['metrics']
        for k in COL:
            assert metric['correct'][k]==metric['correct']['P']+metric['fixes'][k]-metric['harms'][k]
            assert metric['peers'][k]==N*UNIT*int(k not in 'PT')
        tests={k:assess([r['I']-r[k] for r in row['pools']],draws) for k in COMPARE}
        row['tests']=tests
        primary.append(tests['B'])
        secondary.extend(tests[k] for k in COMPARE[1:])
    assert len(primary)==2 and len(secondary)==8
    joint=dict(p=max(v['p'] for v in primary),
               met=all(v['p']<=.05 and v['mean']>10 and v['minLeaveOne']>0 for v in primary))
    holm(primary)
    holm(secondary)
    return dict(joint=joint,datasets=datasets)


if __name__=='__main__':
    assert lock()==read('lock.json')
    release='--release' in sys.argv
    if release:
        assert not any((HERE/k).exists() for k in ('results.json','labels.gz'))
    truth=(WORK/'targets.bin').read_bytes() if release else read('labels.gz')
    assert sha(truth)==read('inputs.json')['truth']
    result=score(truth)
    check('labels.gz',truth,'--release')
    check('results.json',result,'--release')
    print('Primary conjunction',result['joint'])
    for name,row in result['datasets'].items():
        print(name,row['tests']['B'])
