"""Build unsigned-byte P, L, T, S, D1, D2, D3 predictions without the test labels."""
import gzip
from hashlib import sha256
import json
import sys
import numpy as np
from prepare import HERE, ROOT, write


def visible(name, digest):
    raw=(ROOT/(name+'.bin')).read_bytes()
    assert sha256(raw).hexdigest()==digest
    return np.frombuffer(raw,dtype='u1')


def pixels(x):
    return x.reshape(-1,14,2,14,2).sum(axis=(2,4),dtype=np.int64).reshape(-1,196)


def d2(query, rows):
    return ((query*query).sum(axis=1)[:,None]+(rows*rows).sum(axis=1)[None,:]
            -2*(query@rows.T))


def decide(node, q, x, y):
    if node==0:
        classes=np.unique(y)
        centers=[]
        for label in classes:
            part=x[y==label]
            centers.append((2*part.sum(axis=0)+len(part))//(2*len(part)))
        return classes[d2(q,np.stack(centers)).argmin(axis=1)]
    if node==3:
        costs=np.zeros((len(q),len(x)),dtype=np.int64)
        for k in range(0,len(x),8):
            costs[:,k:k+8]=np.abs(q[:,None,:]-x[None,k:k+8,:]).sum(axis=2)
        return y[costs.argmin(axis=1)]
    dist=d2(q,x)
    order=dist.argsort(axis=1,kind='stable')[:,:(5 if node==1 else 7)]
    votes=np.ones(order.shape,dtype=np.int64)
    if node==2:
        votes=10**12//(10000+np.take_along_axis(dist,order,axis=1))
    labels=y[order]
    # Each candidate inherits its class total. The first maximum is the closest winner.
    totals=((labels[:,:,None]==labels[:,None,:])*votes[:,None,:]).sum(axis=2)
    return labels[np.arange(len(q)),totals.argmax(axis=1)]


def panel():
    spec=json.loads((HERE/'inputs.json').read_bytes())
    ex=json.loads((HERE/'exchange.json').read_bytes())
    tr=visible('train',spec['trainSHA256']).reshape(-1,785)
    x=pixels(tr[:,:784])
    y=tr[:,784].copy()
    feedback=visible('readback',ex['verified']).reshape(-1,32)
    assert np.array_equal(y.reshape(-1,64)[:,32:],feedback)
    y.reshape(-1,64)[:,32:]=feedback
    queries=pixels(visible('query',spec['querySHA256']))
    raw=bytearray()
    cursor=0
    coverage=[]
    for pool,sizes in enumerate(spec['counts']):
        split=cursor+sum(sizes[:4])
        end=cursor+sum(sizes)
        for node in range(4):
            # Own test block, then every novel writer in this pool.
            q=np.concatenate((queries[cursor:cursor+sizes[node]],queries[split:end]))
            cursor+=sizes[node]
            base=(4*pool+node)*64+np.arange(32)
            own=base+32
            donors=[(4*pool+(node+h)%4)*64+32+np.arange(32) for h in range(1,4)]
            mix=np.stack(donors,axis=1).ravel()[:32]
            sets=[base]+[np.concatenate((base,z)) for z in [own,mix,*donors]]
            assert all(len(np.unique(a))==len(a) for a in sets)
            coverage.append([len(np.unique(y[a])) for a in sets])
            preds=[decide(node,q,x[a],y[a]) for a in sets]
            preds.insert(1,y[base][d2(q,x[base]).argmin(axis=1)])
            raw.extend(np.column_stack(preds).astype('u1').tobytes())
        assert cursor==split
        cursor=end
    assert cursor==len(queries) and len(raw)==7*(spec['familiar']+4*spec['novel'])
    return bytes(raw), coverage


if __name__=='__main__':
    raw, coverage=panel()
    stats={'positions':len(raw)//7,'predictionsSHA256':sha256(raw).hexdigest(),
           'inputsSHA256':sha256((HERE/'inputs.json').read_bytes()).hexdigest(),
           'exchangeSHA256':sha256((HERE/'exchange.json').read_bytes()).hexdigest(),
           'classesTotal':list(map(sum,zip(*coverage))), 'nodes':len(coverage)}
    if '--freeze' in sys.argv:
        assert not any((HERE/x).exists() for x in ['lock.json','predictions.gz'])
        (HERE/'predictions.gz').write_bytes(gzip.compress(raw,mtime=0))
        write(HERE/'lock.json',stats)
    else:
        assert raw==gzip.decompress((HERE/'predictions.gz').read_bytes())
        assert stats==json.loads((HERE/'lock.json').read_bytes())
    print(stats)
