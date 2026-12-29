"""Predict from public feature vectors and verified training labels. No test labels."""
import gzip
import io
import json
import sys
import numpy as np
from split import HERE, ROOT, N, TRAIN, TEST, digest, seal

sys.path.insert(0, str(HERE.parent / 'writers'))
from predict import decide, d2


def features(raw, width):
    x = np.loadtxt(io.BytesIO(raw), dtype=np.int64, delimiter=',')
    assert x.shape == (N*4*width,54)
    assert np.array_equal(x[:,10:14].argmax(axis=1),np.tile(np.repeat(np.arange(4),width),N))
    scales = np.array([1000,360,60,1000,500,5000,255,255,255,5000]+[1]*44)
    return ((512*x+scales)//(2*scales)).reshape(N,4*width,54)


def generate():
    meta = json.loads((HERE/'inputs.json').read_bytes())
    def load(name, expected=None):
        raw = (ROOT/(name+'.bin')).read_bytes()
        assert digest(raw) == (expected or meta[name+'SHA256'])
        return raw
    x = features(load('history'),TRAIN)
    q = features(load('query'),TEST)
    y = np.frombuffer(load('classes'),dtype='u1').copy().reshape(N,4,TRAIN)
    ex = json.loads((HERE/'exchange.json').read_bytes())
    labels = np.frombuffer(load('readback',ex['verified']),dtype='u1').reshape(N,4,6)
    assert np.array_equal(y[:,:,6:],labels)
    y[:,:,6:] = labels
    extras = np.arange(48).reshape(4,12)[:,6:]
    pred, routes = bytearray(), bytearray()
    for pool in range(N):
        order = sorted(range(4), key=lambda i:digest(f'aen52/assign/{pool}/{i}'.encode()))
        nearest = d2(q[pool],x[pool,extras.ravel()]).argsort(axis=1,kind='stable')[:,:6]
        routes.extend(nearest.astype('u1').tobytes())
        ypool = y[pool].reshape(-1)
        for model, owner in enumerate(order):
            first = owner*12+np.arange(6)
            mix = extras[[(owner+i)%4 for i in (1,2,3)],:2].T.ravel()
            def infer(rows, queries):
                return decide(model,queries,x[pool,rows],ypool[rows])
            cols = [infer(first,q[pool])]
            cols.extend(infer(np.concatenate((first,t)),q[pool]) for t in [*extras,mix])
            cols.append(np.array([infer(np.concatenate((first,extra)),z[None,:])[0]
                                  for z, extra in zip(q[pool], extras.ravel()[nearest])]))
            block = np.column_stack(cols)
            assert block.shape == (4*TEST,7) and block.dtype == np.uint8
            pred.extend(block.tobytes())
    for name, data in [('pred.gz',pred),('nearest.gz',routes)]:
        path = HERE/name
        if '--freeze' in sys.argv:
            with path.open('xb') as f:
                f.write(gzip.compress(bytes(data),mtime=0))
        assert gzip.decompress(path.read_bytes()) == data
    lock = {k:digest((HERE/k).read_bytes()) for k in
            ('inputs.json','exchange.json','pred.gz','nearest.gz')}
    seal('lock.json',lock,'--freeze')
    print(lock)


if __name__ == '__main__':
    generate()
