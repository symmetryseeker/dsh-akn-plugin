"""Blind phase. For each task/split/node/query emit P, S, L, in that order."""
from hashlib import sha256
import gzip
import json
import sys
import numpy as np
from histories import allocate, load, priority
from prepare import HERE, WORK, write


def transform(x, low, high):
    diff = high - low
    scaled = (x - low) * 1000 / np.where(diff > 0, diff, 1)
    return np.where(diff > 0, np.clip(np.rint(scaled), -10000, 11000), 0).astype(np.int64)


def distance(q, x):
    return ((q*q).sum(axis=1)[:, None] + (x*x).sum(axis=1)[None, :] - 2*(q @ x.T))


def classify(q, x, y, classes, node):
    # Balanced class counts make the common denominator of all class means identical.
    if node in (0, 2):
        groups = np.stack([x[y == c] for c in range(classes)])
        if node == 0:
            return distance(q * groups.shape[1], groups.sum(axis=1)).argmin(axis=1)
        centers = (2 * np.median(groups, axis=1)).astype(np.int64)
        return np.abs(2*q[:, None, :] - centers[None, :, :]).sum(axis=2).argmin(axis=1)
    d = distance(q, x)
    evidence = np.eye(classes, dtype=np.int64)[y]
    if node == 1:
        indices = d.argsort(axis=1, kind='stable')[:, :5]
        return evidence[indices].sum(axis=1).argmax(axis=1)
    assert node == 3
    return ((10**12 // (10000+d)) @ evidence).argmax(axis=1)


def predict(name, data, senders):
    assert senders == allocate(name, data)
    lookup = {i: x for i, x, y in data['train']}
    total = data['classes']
    for r in range(4):
        history = [(i,c,s) for s,items in enumerate(senders) for t,i,c in items if t == r]
        history.sort(key=lambda row: priority(name,r,row[0]))
        assert len(history) == len(set(i for i,c,s in history)) == 4 * data['k'] * total
        train = np.array([lookup[i] for i,c,s in history], dtype=float)
        labels = np.array([c for i,c,s in history])
        for node in range(4):
            local = np.array([s==node for i,c,s in history])
            lo, hi = train[local].min(axis=0), train[local].max(axis=0)
            x = transform(train,lo,hi)
            query = transform(np.array(data['query'],dtype=float),lo,hi)
            for start in range(0,len(query),512):
                q = query[start:start+512]
                own = classify(q,x[local],labels[local],total,node)
                shared = classify(q,x,labels,total,node)
                nearest = labels[local][distance(q,x[local]).argmin(axis=1)]
                yield np.column_stack((own,shared,nearest)).astype('u1').tobytes()


def main():
    refs = json.loads((HERE/'inputs.json').read_bytes())['inputs']
    back = json.loads((WORK/'back.json').read_bytes())
    assert list(back) == list(refs)
    raw = b''.join(block for name,spec in refs.items()
                   for block in predict(name,load(name,spec),back[name]))
    assert len(raw) == 3*16*sum(t['test'] for t in refs.values())
    lock = {'positions':len(raw)//3, 'predictionSHA256':sha256(raw).hexdigest(),
            'inputsSHA256':sha256((HERE/'inputs.json').read_bytes()).hexdigest(),
            'exchangeSHA256':sha256((HERE/'exchange.json').read_bytes()).hexdigest()}
    dest = HERE/'predictions.gz'
    if '--freeze' in sys.argv:
        assert not dest.exists() and not (HERE/'lock.json').exists()
        dest.write_bytes(gzip.compress(raw,mtime=0))
        write(HERE/'lock.json',lock,2)
    else:
        assert lock == json.loads((HERE/'lock.json').read_bytes())
        assert gzip.decompress(dest.read_bytes()) == raw
    print(lock)


if __name__ == '__main__':
    main()
