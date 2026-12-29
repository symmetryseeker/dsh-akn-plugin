"""Freeze forecasts and audit requests, without opening targets.bin."""
import gzip
import json
import sys
import numpy as np
from panel import HERE,ROOT,N,Q,sha,seal
from send import visible
from decisions import select,corrected


# Identical integer kernels to ../selective/forecast.py, with no panel imports.
def distances(q,x,manhattan=False):
    if manhattan:
        return np.column_stack([np.abs(q-r).sum(axis=1) for r in x])
    return (q*q).sum(axis=1)[:,None]+(x*x).sum(axis=1)-2*(q@x.T)


def decide(a,costs,classes):
    if a in (0,3):
        i=costs.argmin(axis=1)
        return classes[np.arange(len(i)),i]
    idx=costs.argsort(axis=1,kind='stable')[:,:(5 if a==1 else 7)]
    labs=np.take_along_axis(classes,idx,axis=1)
    w=np.ones_like(labs) if a==1 else 10**12//(10000+np.take_along_axis(costs,idx,axis=1))
    tally=((labs[:,:,None]==labs[:,None,:])*w[:,None,:]).sum(axis=2)
    return labs[np.arange(len(idx)),tally.argmax(axis=1)]


def one(x,q,own,packet):
    seed=x[:12]
    past=packet[:,:6,1]
    flags=((packet[:,:6,0]!=past).sum(axis=1)>=2).tolist()
    now=packet[:,6:,:]
    truth=now[:,:,1].ravel().tolist()
    peers=x[30:].reshape(3,30,-1)[:,12:,:].reshape(54,-1)
    d=distances(q,peers)
    priv=distances(q,x[12:30])
    near=d.argsort(axis=1,kind='stable')[:,:6]
    self_idx=priv.argsort(axis=1,kind='stable')[:,:6]
    available=[]
    for c in range(3):
        labels=now[:,:,1].copy()
        labels[c]=now[c,:,0]
        available.append(labels.ravel().tolist())
    routes=[]
    out=np.empty((4,Q,24),dtype='u1')
    for a in range(4):
        def base(v):
            cost=distances(v,seed,a==3)
            return decide(a,cost,np.broadcast_to(own[:12],cost.shape))
        local=base(peers.reshape(3,18,-1)[:,6:,:].reshape(36,-1)).tolist()
        primary=distances(q,seed,a==3)
        train_y=np.broadcast_to(own[:12],primary.shape)
        raw=d if a!=3 else distances(q,peers,True)
        cost=np.column_stack((primary,np.take_along_axis(raw,near,axis=1)))
        def network(current):
            offered=np.column_stack((past,np.asarray(current).reshape(3,12))).ravel()
            return decide(a,cost,np.column_stack((train_y,offered[near])))
        own_cost=priv if a!=3 else distances(q,x[12:30],True)
        out[a,:,0]=base(q)
        out[a,:,1]=decide(a,np.column_stack((primary,np.take_along_axis(own_cost,self_idx,axis=1))),
                          np.column_stack((train_y,own[12:30][self_idx])))
        out[a,:,2]=network(truth)
        requests=[]
        for c,delivered in enumerate(available):
            seen={}
            def oracle(j):
                if j not in seen:
                    seen[j]=truth[j]
                assert len(seen)<=6
                return seen[j]
            plan=select(delivered,local,flags,oracle)
            assert list(seen)==plan['D'][:3]
            out[a,:,3+c]=network(delivered)
            out[a,:,12+c]=network(corrected(delivered,plan['D'],oracle))
            assert list(seen)==plan['D']
            for arm,start in [('B',6),('R',9)]:
                out[a,:,start+c]=network(corrected(delivered,plan[arm],truth.__getitem__))
            for h,indices in enumerate(plan['H']):
                out[a,:,15+3*c+h]=network(corrected(delivered,indices,truth.__getitem__))
            requests.append(plan)
        routes.append(dict(local=local,requests=requests))
    return out.tobytes(),routes


def generate():
    messages=(ROOT/'back.json').read_bytes()
    assert sha(messages)==json.loads((HERE/'exchange.json').read_bytes())['readback']
    packets=json.loads(messages)
    table=bytearray()
    records={}
    for name,meta in json.loads((HERE/'inputs.json').read_bytes())['meta'].items():
        x,q,y=visible(name,meta)
        records[name]=[]
        for i in range(N):
            encoded,requests=one(x[i],q[i],y[i,:30],np.array(packets[name][i]))
            table.extend(encoded)
            records[name].append(requests)
    for name,b in [('pred.gz',bytes(table)),('messages.gz',messages),
                   ('requests.gz',json.dumps(records,separators=(',',':')).encode())]:
        path=HERE/name
        if '--freeze' in sys.argv:
            with path.open('xb') as f:
                f.write(gzip.compress(b,mtime=0))
        assert gzip.decompress(path.read_bytes())==b
    print(len(table),'frozen predictions')


if __name__=='__main__':
    generate()
