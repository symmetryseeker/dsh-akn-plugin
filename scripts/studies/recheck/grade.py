"""Grade the three locked panels. Pool statistics and sign comparisons use integers."""
import gzip
import json
from math import comb
from random import Random
import sys
from panel import ROOT,HERE,N,Q,sha,seal
from bounds import ARMS,WIDTH,WEIGHT,STATES,blocks,unpack


def assess(values,draws):
    assert len(values)==N
    above=sum(x>10*WEIGHT for x in values)
    boot=sorted(sum(values[j] for j in trial) for trial in draws)
    total=sum(values)
    return dict(mean=total/(N*WEIGHT),positive=sum(x>0 for x in values),
                negative=sum(x<0 for x in values),above10=above,
                p=sum(comb(N,i) for i in range(above,N+1))/2**N,
                minLeaveOne=(total-max(values))/((N-1)*WEIGHT),
                interval=[boot[j]/(N*WEIGHT) for j in (499,19499)])


def holm(rows):
    level=0
    for i,v in enumerate(sorted(rows,key=lambda row:row['p'])):
        level=min(1,max(level,(len(rows)-i)*v['p']))
        v['holm']=level
        v['met']=level<=.05 and v['mean']>10 and v['minLeaveOne']>0


def empty():
    return dict.fromkeys(ARMS,0)


def evaluate(target,limits):
    sets={}
    start=0
    for name,i,block,size in blocks():
        labels=target[start:start+Q]
        assert len(labels)==Q and max(labels)<size
        start+=Q
        if i==0:
            sets[name]=dict(pools=[],initial=0,stay=empty(),switch=empty(),
                            algorithms=[empty() for _ in range(4)],
                            counts={f:empty() for f in ('correct','fixes','harms','changes','peers','value')})
        panel=sets[name]
        totals=panel['counts']
        pool=empty()
        for a in range(4):
            for j,y in enumerate(labels):
                b=(a*Q+j)*WIDTH
                p=block[b]
                panel['initial']+=int(p==y)
                for h,c,w in STATES:
                    regime=panel['stay' if h==c else 'switch']
                    for k,col in zip(ARMS,(12+c,9+c,6+c,15+3*c+h,3+c,1,2)):
                        z=block[b+col]
                        fix=int(p!=y==z)
                        harm=int(p==y!=z)
                        changed=int(p!=z)
                        peer=int(k!='T')
                        value=w*(1000*fix-1500*harm-10*changed-peer)
                        pool[k]+=value
                        totals['correct'][k]+=w*int(z==y)
                        totals['fixes'][k]+=w*fix
                        totals['harms'][k]+=w*harm
                        totals['changes'][k]+=w*changed
                        totals['peers'][k]+=w*peer
                        totals['value'][k]+=value
                        regime[k]+=value
                        panel['algorithms'][a][k]+=value
        limit=limits[name][i]
        assert limit['low']<=pool['D']-pool['R']<=limit['high']
        panel['pools'].append(pool)
    assert start==len(target)
    rng=Random(5501)
    draws=[bytes(rng.randrange(N) for _ in range(N)) for _ in range(20000)]
    primary,secondary=[],[]
    for panel in sets.values():
        counts=panel['counts']
        for k in ARMS:
            assert counts['correct'][k]==24*panel['initial']+counts['fixes'][k]-counts['harms'][k]
            assert counts['peers'][k]==N*WEIGHT*int(k!='T')
            assert panel['stay'][k]+panel['switch'][k]==counts['value'][k]
            if k!='H':
                assert panel['stay'][k]==3*panel['switch'][k]
        tests={k:assess([v['D']-v[k] for v in panel['pools']],draws) for k in 'RBHKT'}
        panel['tests']=tests
        primary.append(tests['R'])
        secondary.extend(tests[k] for k in 'BHKT')
    assert len(primary)==3 and len(secondary)==12
    joint=dict(p=max(v['p'] for v in primary),
               met=all(v['p']<=.05 and v['mean']>10 and v['minLeaveOne']>0 for v in primary))
    holm(primary)
    holm(secondary)
    return dict(joint=joint,panels=sets)


def main():
    lock=json.loads((HERE/'lock.json').read_bytes())
    for k in ('inputs.json','exchange.json','pred.gz','messages.gz','requests.gz','limits.json'):
        assert sha((HERE/k).read_bytes())==lock[k]
    limits=json.loads((HERE/'limits.json').read_bytes())
    release='--release' in sys.argv
    if release:
        assert all(not (HERE/k).exists() for k in ('labels.gz','results.json'))
    truth=(ROOT/'targets.bin').read_bytes() if release else unpack('labels.gz')
    assert sha(truth)==json.loads((HERE/'inputs.json').read_bytes())['truth']
    results=evaluate(truth,limits)
    if release:
        with (HERE/'labels.gz').open('xb') as f:
            f.write(gzip.compress(truth,mtime=0))
    seal('results.json',results,'--release')
    print('Three-domain conjunction',results['joint'])
    for name,data in results['panels'].items():
        print(name,data['tests']['R'])


if __name__=='__main__':
    main()
