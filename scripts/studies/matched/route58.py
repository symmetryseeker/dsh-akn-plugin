"""Only the two unlabeled queues' distances to the local seed enter selection."""
from common58 import N,Q,A,K,read,check,HERE,sha

LOCK=('inputs.json','exchange.json','decisions.gz','pred.gz')


def gate(distances):
    assert len(distances)==2*Q and all(isinstance(d,int) and d>=0 for d in distances)
    a,b=distances[:Q],distances[Q:]
    g=int(sum(b)>sum(a))
    v=int(sum((y>x)-(x>y) for x in a for y in b)>0)
    # Exchange the last half of each batch. Preserve original positions for scoring.
    m=int(sum(b[:K])+sum(a[K:])>sum(a[:K])+sum(b[K:]))
    return dict(G=g,V=v,M=m)


def lock():
    return {k:sha((HERE/k).read_bytes()) for k in LOCK}


def verify():
    decisions=read('decisions.gz')
    pred=read('pred.gz')
    assert len(decisions)==len(pred)==N
    totals=[0,0,0]
    for group,out in zip(decisions,pred):
        assert len(group)==len(out)==2*A
        for route,answers in zip(group,out):
            d=route['d']
            assert gate(d)==route['choice']
            p=route['P']
            t,s=answers['T'],answers['S']
            assert len(p)==len(t)==len(s)==2*Q
            assert all(0<=k<Q for k in p+t+s)
            totals[0]+=route['choice']['G']!=route['choice']['V']
            totals[1]+=sum(j!=k for j,k in zip(t,s))
            totals[2]+=sum(d[:Q])==sum(d[Q:])
    print('Forecast audit. G/V disagreements, T/S changes, sum ties',totals)


if __name__=='__main__':
    verify()
    check('lock.json',lock(),'--freeze')
