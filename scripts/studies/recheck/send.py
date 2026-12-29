"""Prepare each proposal using only a sender's twelve seed labels."""
import json
import numpy as np
from panel import ROOT,HERE,N,Q,sha


def visible(name,meta):
    data=(ROOT/(name+'.bin')).read_bytes()
    labels=(ROOT/(name+'.y')).read_bytes()
    assert sha(data)==meta['features'] and sha(labels)==meta['labels']
    x=np.frombuffer(data,dtype='<i2').reshape(-1,meta['cols']).astype(np.int64)
    y=np.frombuffer(labels,dtype='u1').reshape(N,120).astype(np.int64)
    return x[:120*N].reshape(N,120,-1),x[120*N:].reshape(N,Q,-1),y


if __name__=='__main__':
    packets={}
    for name,meta in json.loads((HERE/'inputs.json').read_bytes())['meta'].items():
        x,_,y=visible(name,meta)
        packets[name]=[]
        for i in range(N):
            pool=[]
            for s in range(3):
                j=30*(s+1)
                seed=x[i,j:j+12]
                q=x[i,j+12:j+30]
                d=q[:,None,:]-seed[None,:,:]
                cost=[(d*d).sum(axis=2),np.abs(d).sum(axis=2),-(q@seed.T)][s]
                guess=y[i,j+cost.argmin(axis=1)]
                pool.append(np.stack((guess,y[i,j+12:j+30]),axis=1).tolist())
            packets[name].append(pool)
    (ROOT/'senders.json').write_text(json.dumps(packets,separators=(',',':')),encoding='utf8')
