"""Study 49. Evaluate P/T/S, using only training and calibration labels to choose the routes."""
import gzip
import json
import sys
from hashlib import sha256
import numpy as np
from split import HERE, WORK, write
from predict import pixels, decide


def visible(name, digest):
    data=(WORK/(name+'.bin')).read_bytes()
    assert sha256(data).hexdigest()==digest
    return np.frombuffer(data,dtype=np.uint8)


def utility(p, z, y):
    return 1000*((p!=y) & (z==y)).sum()-1500*((p==y) & (z!=y)).sum()-10*(z!=p).sum()


def gap(cal):
    p,t,s,y=cal.T
    return int(utility(p,s,y)-utility(p,t,y)-len(y))


def choose(feedback):
    margins=[gap(c) for c in feedback]
    fixed=int(sum(margins)>0)
    return [[int(m>0),fixed,int(gap(c[:8])>0)] for m,c in zip(margins,feedback)]


def run():
    meta=json.loads((HERE/'inputs.json').read_bytes())
    ex=json.loads((HERE/'exchange.json').read_bytes())
    h=visible('history',meta['historySHA256']).reshape(-1,785)
    returned=visible('readback',ex['verified']).reshape(100,32)
    labels=h[:,784].copy().reshape(100,64)
    assert np.array_equal(labels[:,32:],returned)
    labels[:,32:]=returned
    labels=labels.ravel()
    x=pixels(h[:,:784])
    c=visible('calibration',meta['calibrationSHA256']).reshape(-1,785)
    cal=pixels(c[:,:784]).reshape(200,32,196)
    feedback=c[:,784].reshape(200,32)
    test=pixels(visible('test',meta['testSHA256']))
    offsets=np.cumsum([0]+meta['counts'])
    assert offsets[-1]==len(test)
    archives={'cal':bytearray(),'pred':bytearray(),'routes':bytearray()}
    for i in range(100):
        pool,receiver=divmod(i,4)
        current=np.arange(32)+64*i
        peer=np.array([64*(4*pool+(receiver+1+j%3)%4)+32+j//3 for j in range(32)])
        sets=[current,np.r_[current,current+32],np.r_[current,peer]]
        def evaluate(q):
            return np.column_stack([decide(receiver,q,x[ids],labels[ids]) for ids in sets]).astype('u1')
        streams=[i]+list(range(100+4*pool,104+4*pool))
        known=[np.column_stack((evaluate(cal[w]),feedback[w])) for w in streams]
        routes=choose(known)
        for w,prior,select in zip(streams,known,routes):
            archives['routes'].extend(bytes(select))
            archives['cal'].extend(prior.tobytes())
            archives['pred'].extend(evaluate(test[offsets[w]:offsets[w+1]]).tobytes())
    assert len(archives['pred'])==3*(meta['homeTests']+4*meta['newTests'])
    return archives


if __name__=='__main__':
    archives=run()
    lock={k:sha256(v).hexdigest() for k,v in archives.items()}
    for file in ['inputs.json','exchange.json']:
        lock[file]=sha256((HERE/file).read_bytes()).hexdigest()
    freeze='--freeze' in sys.argv
    if freeze:
        assert not (HERE/'lock.json').exists()
    for name,raw in archives.items():
        path=HERE/(name+'.gz')
        if freeze:
            assert not path.exists()
            path.write_bytes(gzip.compress(raw,mtime=0))
        else:
            assert gzip.decompress(path.read_bytes())==raw
    if freeze:
        write(HERE/'lock.json',lock)
    else:
        assert json.loads((HERE/'lock.json').read_bytes())==lock
    print('Verified',len(archives['routes'])//3,'stream decisions and',len(archives['pred'])//3,'held-out triples.')
