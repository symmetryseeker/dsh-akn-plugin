"""Two distinct stages. Freeze all local choices before reading any extra packet."""
import json
import sys
import numpy as np
from common58 import WORK,N,Q,A,K,prepared,sha,check,read
from route58 import gate


def representation(x,a):
    if a<2:
        return x
    return x.reshape(-1,12,2,12,2).sum(axis=(2,4),dtype='i4').reshape(-1,144)


def nearest(q,x,y,a):
    # Distances are small non-negative integers, with stable first-position ties.
    f,g=representation(q,a),representation(x,a)
    if a%2==0:
        cost=(f*f).sum(axis=1)[:,None]+(g*g).sum(axis=1)-2*(f@g.T)
    else:
        cost=np.abs(f[:,None,:]-g[None,:,:]).sum(axis=2)
    i=cost.argmin(axis=1)
    return cost[np.arange(len(q)),i],np.asarray(y)[i]


def local():
    q=np.frombuffer(prepared('queue.u8'),dtype='u1').reshape(N,2*Q,576).astype('i4')
    x=np.frombuffer(prepared('train.u8'),dtype='u1').reshape(N,2,Q,576)
    y=json.loads(prepared('classes.json'))
    routes=[]
    for i in range(N):
        group=[]
        for r in range(2):
            seed=x[i,r,:K].astype('i4')
            for a in range(A):
                d,p=nearest(q[i],seed,y[i][:K],a)
                group.append(dict(d=d.tolist(),P=p.tolist(),choice=gate(d.tolist())))
        routes.append(group)
    check('decisions.gz',routes,'--freeze')
    print('Local routes and first answers verified',N*2*A)


def finalize():
    routes=read('decisions.gz')
    q=np.frombuffer(prepared('queue.u8'),dtype='u1').reshape(N,2*Q,576).astype('i4')
    x=np.frombuffer(prepared('train.u8'),dtype='u1').reshape(-1,576).astype('i4')
    y=json.loads(prepared('classes.json'))
    raw=(WORK/'back.json').read_bytes()
    assert sha(raw)==read('exchange.json')['readback']
    packets=json.loads(raw)
    results=[]
    for i in range(N):
        group=[]
        for r in range(2):
            own=2*i+r
            extra=list(range(own*Q+K,(own+1)*Q))
            peer=packets[own^1]
            assert peer==[[(own^1)*Q+K+j,k] for j,k in enumerate(y[i][K:])]
            for a in range(A):
                first=routes[i][r*A+a]
                out={}
                for k,ids,labels in [('T',extra,y[i][K:]),('S',[v[0] for v in peer],[v[1] for v in peer])]:
                    dist,answer=nearest(q[i],x[ids],labels,a)
                    out[k]=np.where(dist<first['d'],answer,first['P']).tolist()
                group.append(out)
        results.append(group)
    check('pred.gz',results,'--freeze')
    print('Matched local and peer answers',N*2*A*2*Q*2)


if __name__=='__main__':
    if '--local' in sys.argv:
        local()
    else:
        finalize()
