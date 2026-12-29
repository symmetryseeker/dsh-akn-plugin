"""Freeze the entire visible decision table before loading test labels."""
import gzip
import json
import sys
import numpy as np
from split import HERE, ROOT, sha, seal
from propose import read

sys.path.insert(0,str(HERE.parent/'writers'))
from predict import decide, d2


def freeze():
    meta = json.loads((HERE/'inputs.json').read_bytes())
    receipts = json.loads((HERE/'exchange.json').read_bytes())
    train = read('history','<i2',(30,4,50,617))
    private_y = read('classes','u1',(30,4,50))[:,0]
    messages = read('readback','u1',(30,3,24,2),receipts['verified'])
    assert (ROOT/'proposal.bin').read_bytes()==messages.astype('u1').tobytes()
    queries = read('query','<i2',(-1,617))
    pred, audit, routes = bytearray(),bytearray(),[]
    start = 0
    for pool,n in enumerate(meta['counts']):
        q = queries[start:start+n]
        start += n
        x = train[pool,0]
        y = private_y[pool]
        other = train[pool,1:,26:].reshape(72,617)
        pair = messages[pool]
        # Full truth is present in the offline simulator. Only the three
        # permitted current snapshots are passed to the receiver.
        views = []
        for delayed in range(3):
            seen = pair[:,:,1].copy()
            seen[delayed,6:] = pair[delayed,6:,0]
            views.append(seen.ravel())
        errors = (pair[:,:6,0]!=pair[:,:6,1]).sum(axis=1).tolist()
        private = d2(q,x[26:]).argsort(axis=1,kind='stable')[:,:6]
        rank = d2(q,other).argsort(axis=1,kind='stable')
        def subset(eligible):
            return rank[eligible[rank]].reshape(n,-1)[:,:6]
        ids = np.arange(72)
        corrected = subset(ids%24<6)
        options = [rank[:,:6]] + [subset((ids%24<6)|(ids//24!=s)) for s in range(3)]
        entry = dict(errors=errors,gate=[int(e>=2) for e in errors],drops=[])
        for a in range(4):
            def base(v):
                return decide(a,v,x[:26],y[:26])
            def augmented(v,xx,yy):
                return decide(a,v[None,:],np.vstack((x[:26],xx)),np.concatenate((y[:26],yy)))[0]
            check = base(other.reshape(3,24,617)[:,6:].reshape(-1,617)).reshape(3,18)
            audit.extend(check.astype('u1').tobytes())
            drops = []
            for v in views:
                differences = (check!=v.reshape(3,24)[:,6:]).sum(axis=1)
                drops.append(int(np.argmax(differences)))
            entry['drops'].append(drops)
            for i,(question,p) in enumerate(zip(q,base(q))):
                j = 26+private[i]
                k = corrected[i]
                group = [p,augmented(question,x[j],y[j]),
                         augmented(question,other[k],views[0][k])]
                for v in views:
                    group.extend(augmented(question,other[m[i]],v[m[i]]) for m in options)
                pred.extend(map(int,group))
        routes.append(entry)
    assert start==1559 and len(pred)==1559*4*15 and len(audit)==30*4*54
    payloads = {'pred.gz':pred,'audit.gz':audit,'messages.gz':messages.astype('u1').tobytes()}
    for name,data in payloads.items():
        path = HERE/name
        if '--freeze' in sys.argv:
            with path.open('xb') as f:
                f.write(gzip.compress(bytes(data),mtime=0))
        assert gzip.decompress(path.read_bytes())==data
    seal('routes.json',routes,'--freeze')
    lock = {k:sha((HERE/k).read_bytes()) for k in [*payloads,'inputs.json','exchange.json','routes.json']}
    seal('lock.json',lock,'--freeze')
    print(lock)


if __name__=='__main__':
    freeze()
