"""Report paired, full-batch effects. No later choice of model or subset."""
from math import comb
from random import Random
import sys
from common58 import HERE,N,Q,K,A,UNIT,check,read,prepared,compact,sha
from route58 import lock

ARMS='PTSGVRMH'
TESTS=['G-H','G-T','G-S','G-V','G-R','away','home','M-T']
DEN=2*UNIT  # exact half-weight for the random assignment


def stats(x,draws):
    assert len(x)==N
    above=sum(v>10*DEN for v in x)
    sample=sorted(sum(x[i] for i in draw) for draw in draws)
    return dict(mean=sum(x)/(N*DEN),positive=sum(v>0 for v in x),negative=sum(v<0 for v in x),
                above10=above,minLeaveOne=(sum(x)-max(x))/((N-1)*DEN),
                p=sum(comb(N,j) for j in range(above,N+1))/2**N,
                interval=[sample[i]/(N*DEN) for i in (499,19499)])


def adjust(rows):
    previous=0
    for j,r in enumerate(sorted(rows,key=lambda v:v['p'])):
        previous=min(1,max(previous,(len(rows)-j)*r['p']))
        r['adjusted']=previous
        r['met']=previous<=.05 and r['mean']>10 and r['minLeaveOne']>0


def vector():
    return dict.fromkeys(ARMS,0)


def group(route,answers,truth):
    # Every history policy and the oracle are evaluated separately per receiver and metric.
    pools=vector()
    algorithms=[vector() for _ in range(A)]
    metrics={k:vector() for k in ('correct','fixes','harms','changes','peers')}
    source={'home':0,'away':0}
    pick=[0,0,0]  # peer-origin queues routed to the peer by G and V, oracle always-peer choices
    labels=truth['targets'][0]+truth['targets'][1]
    assert all(sorted(row)==list(range(Q)) for row in truth['targets'])
    for s,(u,out) in enumerate(zip(route,answers)):
        a=s%A
        away=truth['flip']^(1-s//A)
        choice=u['choice']
        pick[0]+=choice['G']==away
        pick[1]+=choice['V']==away
        totals=vector()
        per={k:vector() for k in metrics}
        effect=[0,0]
        for j,t in enumerate(labels):
            p=u['P'][j]
            batch=j//Q
            mixed=batch^int(j%Q>=K)
            arms=dict(P='PP',T='TT',S='SS',R='TS')
            for k in 'GVM':
                arms[k]=('SS' if choice[k]==(mixed if k=='M' else batch) else 'TT')
            vals={}
            for k,z in [('P',p),('T',out['T'][j]),('S',out['S'][j])]:
                fix=int(p!=t==z)
                harm=int(z!=t==p)
                different=int(z!=p)
                peer=int(k=='S')
                vals[k]=[1000*fix-1500*harm-10*different-peer,int(z==t),fix,harm,different,peer]
            effect[batch]+=vals['S'][0]-vals['T'][0]
            for k,pair in arms.items():
                for role in pair:
                    totals[k]+=vals[role][0]
                    for field,v in zip(per,vals[role][1:]):
                        per[field][k]+=v
        oracle='S' if totals['S']>totals['T'] else 'T'
        pick[2]+=oracle=='S'
        totals['H']=totals[oracle]
        for field in per:
            per[field]['H']=per[field][oracle]
        g=choice['G']
        assert totals['G']-totals['H']==2*min(effect[g],-effect[1-g])
        # Convert half-panel S minus T sums to full-panel double-weight units.
        source['away']+=4*effect[away]
        source['home']+=4*effect[1-away]
        for k in ARMS:
            pools[k]+=totals[k]
            algorithms[a][k]+=totals[k]
            for field in metrics:
                metrics[field][k]+=per[field][k]
    assert source['away']+source['home']==2*(pools['S']-pools['T'])
    for k in ARMS:
        assert metrics['correct'][k]==metrics['correct']['P']+metrics['fixes'][k]-metrics['harms'][k]
    for k in 'GVRM':
        assert metrics['peers'][k]==UNIT
    return dict(value=pools,algorithms=algorithms,metrics=metrics,source=source,picks=pick)


def score(truth):
    routes,pred=read('decisions.gz'),read('pred.gz')
    assert len(truth)==len(routes)==len(pred)==N
    pools=[group(u,v,y) for u,v,y in zip(routes,pred,truth)]
    rng=Random(5801)
    draws=[bytes(rng.randrange(N) for _ in range(N)) for _ in range(20000)]
    tests={}
    for k in TESTS:
        x=[p['source'][k] if k in p['source'] else p['value'][k[0]]-p['value'][k[2]] for p in pools]
        tests[k]=stats(x,draws)
    adjust([tests['G-H']])
    adjust([tests[k] for k in TESTS[1:]])
    return dict(tests=tests,pools=pools)


if __name__=='__main__':
    import json
    assert lock()==read('lock.json')
    if '--release' in sys.argv:
        assert not any((HERE/k).exists() for k in ('labels.gz','results.json'))
        truth=json.loads(prepared('truth.json'))
    else:
        truth=read('labels.gz')
    assert sha(compact(truth))==read('inputs.json')['hashes']['truth.json']
    result=score(truth)
    check('labels.gz',truth,'--release')
    check('results.json',result,'--release')
    print('G vs best fixed source',result['tests']['G-H'])
