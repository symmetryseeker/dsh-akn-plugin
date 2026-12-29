"""Commit all deployable requests before the process that handles evaluation queries."""
import gzip
import json
import sys
import numpy as np
from data56 import HERE,ROOT,N,Q,sha
from send56 import arrays

sys.path.insert(0,str(HERE.parent/'recheck'))
from forecast import decide, distances
from decisions import corrected

NOW=np.arange(54).reshape(3,18)[:,6:].ravel()
K=(1,5,7,1)


def freeze(name,raw):
    file=HERE/name
    if '--freeze' in sys.argv:
        with file.open('xb') as f:
            f.write(gzip.compress(raw,mtime=0))
    assert gzip.decompress(file.read_bytes())==raw


def compact(obj):
    return json.dumps(obj,separators=(',',':')).encode()


def snapshots(packet):
    for c in range(3):
        visible=packet[:,:,1].copy()
        visible[c,6:]=packet[c,6:,0]
        yield visible.ravel()


def choose(view,local,weights,ask,adaptive=True):
    priority=[sorted(range(12*s,12*s+12),key=lambda j:(
        view[j]==local[j], -int(weights[j]) if view[j]!=local[j] else 0,j)) for s in range(3)]
    lead=[v[0] for v in priority]
    bad=[s for s,j in enumerate(lead) if ask(j)!=view[j]]
    assert len(bad)<=1
    more=priority[bad[0]][1:4] if adaptive and bad else [v[1] for v in priority]
    return lead+more


def apply(view,indices,truth):
    values=view.copy()
    values[NOW]=corrected(view[NOW].tolist(),indices,truth.__getitem__)
    return values


class Batch:
    def __init__(self,x,y,q,a):
        self.a=a
        self.initial=y[:12]
        self.seed=x[:12]
        self.peers=x[30:].reshape(3,30,-1)[:,12:,:].reshape(54,-1)
        self.probes=q
        self.first=distances(q,self.seed,a==3)
        scan=distances(q,self.peers)
        self.near=scan.argsort(axis=1,kind='stable')[:,:6]
        self.hits=np.bincount(self.near.ravel(),minlength=54)[NOW].tolist()
        cost=distances(q,self.peers,True) if a==3 else scan
        self.cost=np.column_stack((self.first,np.take_along_axis(cost,self.near,axis=1)))
        self.seed_y=np.broadcast_to(self.initial,self.first.shape)
        self.voters=self.cost.argsort(axis=1,kind='stable')[:,:K[a]]

    def local(self):
        cost=distances(self.peers[NOW],self.seed,self.a==3)
        return decide(self.a,cost,np.broadcast_to(self.initial,cost.shape))

    def attached(self,view):
        return np.column_stack((self.seed_y,view[self.near]))

    def predict(self,view):
        return decide(self.a,self.cost,self.attached(view))

    def influence(self,view,local):
        plain=self.predict(view)
        counts=[0]*36
        for j in np.flatnonzero(view[NOW]!=local):
            substitute=view.copy()
            substitute[NOW[j]]=local[j]
            counts[j]=int(np.count_nonzero(plain!=self.predict(substitute)))
            assert counts[j]<=self.hits[j]
        return counts


def plan(x,y,q,packet,a):
    batch=Batch(x,y,q,a)
    local=batch.local()
    truth=packet[:,6:,1].ravel().tolist()
    choices=[]
    for view in snapshots(packet):
        influence=batch.influence(view,local)
        options={'D':[0]*36,'I':influence,'R':influence,'B':batch.hits}
        requests={arm:choose(view[NOW],local,weights,truth.__getitem__,arm!='R')
                  for arm,weights in options.items()}
        assert requests['R'][:3]==requests['I'][:3]
        choices.append(dict(impact=influence,requests=requests))
    return dict(local=local.tolist(),hits=batch.hits,choices=choices)


if __name__=='__main__':
    raw=(ROOT/'back.json').read_bytes()
    assert sha(raw)==json.loads((HERE/'exchange.json').read_bytes())['readback']
    packets=json.loads(raw)
    planned={}
    for name,item in json.loads((HERE/'inputs.json').read_bytes())['meta'].items():
        x,y,probes=arrays(name,item,'xyp')
        planned[name]=[[plan(x[i],y[i,:12],probes[i],np.array(packets[name][i]),a)
                        for a in range(4)] for i in range(N)]
    freeze('messages.gz',raw)
    freeze('plans.gz',compact(planned))
    print('Locked regular requests without evaluation inputs',sha(compact(planned)))
