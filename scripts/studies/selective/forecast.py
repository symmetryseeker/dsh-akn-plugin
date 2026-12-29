"""Generate all 125 decision columns per query per algorithm. No target labels."""
import gzip
import json
import sys
import numpy as np
from panel import HERE, ROOT, hashof, seal
from propose import visible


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


def assemble(name,spec,raw):
    x,local=visible(name,spec)
    q=x[120:]
    n=len(q)
    assert n==spec['unique']
    packet=np.array(raw)
    ids=packet[:,:,1].ravel()
    assert np.array_equal(ids,np.arange(120).reshape(4,30)[1:,12:].ravel())
    assert np.array_equal(local[ids],packet[:,:,3].ravel())
    peers=x[ids]
    errors=(packet[:,:6,2]!=packet[:,:6,3]).sum(axis=1)
    windows=[]
    for c in range(3):
        offered=packet[:,:,3].copy()
        offered[c,6:]=packet[c,6:,2]
        windows.append(offered.ravel())
    # No access to current corrections beyond the selected snapshot below.
    history=x[:12]
    scan=distances(q,peers)
    own=distances(q,x[12:30])
    self_idx=own.argsort(axis=1,kind='stable')[:,:6]
    all_idx=scan.argsort(axis=1,kind='stable')[:,:6]
    present=np.arange(54).reshape(3,18)[:,6:]
    blocked=[]
    for s in range(3):
        masked=scan.copy()
        masked[:,present[s]]=np.iinfo(np.int64).max
        blocked.append(masked.argsort(axis=1,kind='stable')[:,:6])
    pred=np.empty((4,n,125),dtype='u1')
    checks=[]
    for a in range(4):
        base=distances(q,history,a==3)
        yy=np.broadcast_to(local[:12],base.shape)
        pd=scan if a!=3 else distances(q,peers,True)
        own_dist=own if a!=3 else distances(q,x[12:30],True)
        check=decide(a,distances(peers[present.ravel()],history,a==3),
                     np.broadcast_to(local[:12],(36,12)))
        checks.append(check.tolist())
        def plus(d,labels,idx):
            cost=np.column_stack((base,np.take_along_axis(d,idx,axis=1)))
            return decide(a,cost,np.column_stack((yy,labels[idx])))
        pred[a,:,0]=decide(a,base,yy)
        pred[a,:,1]=plus(own_dist,local[12:30],self_idx)
        for c,view in enumerate(windows):
            plain=plus(pd,view,all_idx)
            pred[a,:,2+c]=plain
            mismatch=(check!=view[present.ravel()]).reshape(3,12)
            def demote(positions):
                if len(positions)==0:
                    return plain
                new=scan.copy()
                new[:,positions]*=2
                idx=new.argsort(axis=1,kind='stable')[:,:6]
                return plus(pd,view,idx)
            pred[a,:,5+c]=demote(present[mismatch])
            for h in range(3):
                active=errors[h]>=2
                pred[a,:,8+3*c+h]=plus(pd,view,blocked[h]) if active else plain
                first=17+12*(3*c+h)
                if active:
                    for shift in range(12):
                        subset=present[h,np.roll(mismatch[h],shift)]
                        pred[a,:,first+shift]=demote(subset)
                else:
                    pred[a,:,first:first+12]=plain[:,None]
    assert pred.max()<len(spec['labels'])
    return pred.tobytes(),dict(errors=errors.tolist(),checks=checks)


def generate():
    sources=json.loads((HERE/'inputs.json').read_bytes())['sources']
    back=json.loads((ROOT/'back.json').read_bytes())
    assert back==json.loads((ROOT/'senders.json').read_bytes())
    assert list(back)==[k for k,v in sources.items() if 'ids' in v]
    table=bytearray()
    routes={}
    for name,packet in back.items():
        payload,entry=assemble(name,sources[name],packet)
        table.extend(payload)
        routes[name]=entry
    for name,data in [('pred.gz',table),('messages.gz',json.dumps(back,separators=(',',':')).encode())]:
        path=HERE/name
        if '--freeze' in sys.argv:
            with path.open('xb') as out:
                out.write(gzip.compress(bytes(data),mtime=0))
        assert gzip.decompress(path.read_bytes())==data
    seal('routes.json',routes,'--freeze')
    print(len(table),'predictions')


if __name__=='__main__':
    generate()
