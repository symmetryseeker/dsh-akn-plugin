"""One evaluation, two task-level primary tests, four secondary contrasts per task."""
import gzip
import json
from math import comb
from random import Random
import sys
from data56 import HERE,ROOT,N,Q,sha,seal
from audit56 import KEYS,ARMS,WIDTH,UNIT,blocks,read


def assess(values,draws):
    assert len(values)==N
    above=sum(x>10*UNIT for x in values)
    boot=sorted(sum(values[j] for j in trial) for trial in draws)
    total=sum(values)
    return dict(mean=total/(N*UNIT),positive=sum(x>0 for x in values),
                negative=sum(x<0 for x in values),above10=above,
                p=sum(comb(N,i) for i in range(above,N+1))/2**N,
                minLeaveOne=(total-max(values))/((N-1)*UNIT),
                interval=[boot[j]/(N*UNIT) for j in (499,19499)])


def holm(rows):
    level=0
    for i,v in enumerate(sorted(rows,key=lambda row:row['p'])):
        level=min(1,max(level,(len(rows)-i)*v['p']))
        v['holm']=level
        v['met']=level<=.05 and v['mean']>10 and v['minLeaveOne']>0


def empty():
    return dict.fromkeys(ARMS,0)


def score(truth,limits):
    datasets={}
    start=0
    for name,i,b,v,size in blocks():
        if i==0:
            datasets[name]=dict(initial=0,pools=[],algorithms=[empty() for _ in range(4)],
                metrics={f:empty() for f in ('correct','fixes','harms','changes','peers','value')},
                voteDelta=[0,0,0])
        detail=datasets[name]
        counts=detail['metrics']
        y=truth[start:start+Q]
        start+=Q
        assert len(y)==Q and max(y)<size
        pool=empty()
        for a in range(4):
            for j,t in enumerate(y):
                q=a*Q+j
                p=b[q*WIDTH]
                detail['initial']+=int(p==t)
                for c in range(3):
                    idx=(15+c,6+c,9+c,12+c,3+c,1,18+c,2)
                    for k,col in zip(ARMS,idx):
                        z=b[q*WIDTH+col]
                        fix=int(p!=t==z)
                        harm=int(p==t!=z)
                        change=int(p!=z)
                        peer=int(k!='T')
                        value=1000*fix-1500*harm-10*change-peer
                        counts['correct'][k]+=int(t==z)
                        counts['fixes'][k]+=fix
                        counts['harms'][k]+=harm
                        counts['changes'][k]+=change
                        counts['peers'][k]+=peer
                        counts['value'][k]+=value
                        detail['algorithms'][a][k]+=value
                        pool[k]+=value
                        if k in ('I','D'):
                            detail['voteDelta'][min(2,v[3*q+c])]+=value if k=='I' else -value
        assert limits[name][i]['low']<=pool['I']-pool['D']<=limits[name][i]['high']
        detail['pools'].append(pool)
    assert start==len(truth)
    rng=Random(5601)
    draws=[bytes(rng.randrange(N) for _ in range(N)) for _ in range(20000)]
    primary,secondary=[],[]
    for row in datasets.values():
        m=row['metrics']
        for k in ARMS:
            assert m['correct'][k]==row['initial']*3+m['fixes'][k]-m['harms'][k]
            assert m['peers'][k]==UNIT*N*int(k!='T')
        assert row['voteDelta'][0]==0
        assert sum(row['voteDelta'])==m['value']['I']-m['value']['D']
        tests={k:assess([r['I']-r[k] for r in row['pools']],draws) for k in 'DBRKT'}
        row['tests']=tests
        primary.append(tests['D'])
        secondary.extend(tests[k] for k in 'BRKT')
    assert len(primary)==2 and len(secondary)==8
    joint=dict(p=max(v['p'] for v in primary),
               met=all(v['p']<=.05 and v['mean']>10 and v['minLeaveOne']>0 for v in primary))
    holm(primary)
    holm(secondary)
    return dict(joint=joint,datasets=datasets)


def main():
    lock=json.loads((HERE/'lock.json').read_bytes())
    for k in KEYS+['limits.json']:
        assert sha((HERE/k).read_bytes())==lock[k]
    limits=json.loads((HERE/'limits.json').read_bytes())
    release='--release' in sys.argv
    if release:
        assert not any((HERE/k).exists() for k in ('results.json','labels.gz'))
    truth=(ROOT/'targets.bin').read_bytes() if release else read('labels.gz')
    assert sha(truth)==json.loads((HERE/'inputs.json').read_bytes())['truth']
    results=score(truth,limits)
    if release:
        with (HERE/'labels.gz').open('xb') as f:
            f.write(gzip.compress(truth,mtime=0))
    seal('results.json',results,'--release')
    print('Primary conjunction',results['joint'])
    for name,row in results['datasets'].items():
        print(name,row['tests']['D'])


if __name__=='__main__':
    main()
