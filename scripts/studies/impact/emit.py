"""Evaluate frozen choices and a separate transductive diagnostic. Never load TEST labels."""
import gzip
import json
import numpy as np
from data56 import HERE,N,Q
from send56 import arrays
from rank import Batch,apply,choose,snapshots,compact,freeze,distances,decide,NOW


def execute(x,y,q,a,packet,record):
    batch=Batch(x,y[:12],q,a)
    local=batch.local()
    assert record['local']==local.tolist()
    truth=packet[:,6:,1].ravel().tolist()
    out=np.empty((Q,21),dtype='u1')
    out[:,0]=decide(a,batch.first,batch.seed_y)
    priv=distances(q,x[12:30])
    near=priv.argsort(axis=1,kind='stable')[:,:6]
    d=distances(q,x[12:30],True) if a==3 else priv
    cost=np.column_stack((batch.first,np.take_along_axis(d,near,axis=1)))
    out[:,1]=decide(a,cost,np.column_stack((batch.seed_y,y[near+12])))
    out[:,2]=batch.predict(packet[:,:,1].ravel())
    witnesses=np.empty((Q,3),dtype='u1')
    diagnostic=[]
    for c,view in enumerate(snapshots(packet)):
        info=record['choices'][c]
        impact=batch.influence(view,local)
        extra=choose(view[NOW],local,impact,truth.__getitem__)
        diagnostic.append(dict(impact=impact,chosen=extra))
        choices={**info['requests'],'X':extra}
        out[:,3+c]=batch.predict(view)
        applied={}
        for arm,start in [('D',6),('B',9),('R',12),('I',15),('X',18)]:
            updated=apply(view,choices[arm],truth)
            out[:,start+c]=batch.predict(updated)
            applied[arm]=batch.attached(updated)
        changed=applied['D']!=applied['I']
        witnesses[:,c]=np.take_along_axis(changed,batch.voters,axis=1).sum(axis=1)
        assert not np.any((out[:,6+c]!=out[:,15+c])&(witnesses[:,c]==0))
    return out.tobytes(),witnesses.tobytes(),diagnostic


if __name__=='__main__':
    plans=json.loads(gzip.decompress((HERE/'plans.gz').read_bytes()))
    messages=json.loads(gzip.decompress((HERE/'messages.gz').read_bytes()))
    table,delta=bytearray(),bytearray()
    diag={}
    for name,spec in json.loads((HERE/'inputs.json').read_bytes())['meta'].items():
        x,y,q=arrays(name,spec,'xyq')
        diag[name]=[]
        for i in range(N):
            group=[]
            for a in range(4):
                raw,w,aux=execute(x[i],y[i,:30],q[i],a,np.array(messages[name][i]),plans[name][i][a])
                table.extend(raw)
                delta.extend(w)
                group.append(aux)
            diag[name].append(group)
    freeze('pred.gz',bytes(table))
    freeze('votes.gz',bytes(delta))
    freeze('diagnostic.gz',compact(diag))
    print('Predictions',len(table),'comparisons',len(delta))
