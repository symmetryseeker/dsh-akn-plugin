"""Form sender claims. No evaluation labels or features are used."""
import json
import numpy as np
from data56 import ROOT,HERE,N,Q,sha


def arrays(name,meta,keys):
    shapes={'x':(N,120,-1),'p':(N,Q,-1),'q':(N,Q,-1),'y':(N,120)}
    for k in keys:
        raw=(ROOT/(name+'.'+k)).read_bytes()
        assert sha(raw)==meta['hashes'][k]
        yield np.frombuffer(raw,dtype='u1' if k=='y' else '<i2').reshape(shapes[k]).astype(np.int64)


if __name__=='__main__':
    packets={}
    for name,item in json.loads((HERE/'inputs.json').read_bytes())['meta'].items():
        x,y=arrays(name,item,'xy')
        packets[name]=[]
        for i in range(N):
            rows=[]
            for s in range(3):
                j=30*(s+1)
                seed=x[i,j:j+12]
                q=x[i,j+12:j+30]
                d=q[:,None,:]-seed[None,:,:]
                cost=[(d*d).sum(axis=2),np.abs(d).sum(axis=2),-(q@seed.T)][s]
                guesses=y[i,j+cost.argmin(axis=1)]
                rows.append(np.stack((guesses,y[i,j+12:j+30]),axis=1).tolist())
            packets[name].append(rows)
    (ROOT/'senders.json').write_text(json.dumps(packets,separators=(',',':')),encoding='utf8')
