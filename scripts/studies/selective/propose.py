"""Sender forecasts, each uses only its own initial twelve."""
import json
import numpy as np
from panel import HERE, ROOT, hashof


def visible(name, spec):
    def read(ext,key,dtype):
        data=(ROOT/(name+ext)).read_bytes()
        assert hashof(data)==spec[key]
        return np.frombuffer(data,dtype=dtype).astype(np.int64)
    return read('.bin','features','<i2').reshape(-1,spec['length']), read('.y','classes','u1')


if __name__=='__main__':
    proposals={}
    for name,spec in json.loads((HERE/'inputs.json').read_bytes())['sources'].items():
        if 'ids' not in spec:
            continue
        x,y=visible(name,spec)
        send=[]
        for s in range(3):
            start=(s+1)*30
            seed,q=x[start:start+12],x[start+12:start+30]
            delta=q[:,None,:]-seed[None,:,:]
            cost=[(delta**2).sum(axis=2), np.abs(delta).sum(axis=2), -(q@seed.T)][s]
            initial=y[start+cost.argmin(axis=1)]
            send.append([[s,int(j),int(v),int(y[j])] for j,v in zip(range(start+12,start+30),initial)])
        proposals[name]=send
    (ROOT/'senders.json').write_text(json.dumps(proposals),encoding='utf8')
    print(len(proposals),'tasks')
