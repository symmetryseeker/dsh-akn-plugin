"""Preregistered depth-two policy fitting on the public study 104 panels only."""
import gzip
import json
import sys
from collections import Counter
from hashlib import sha256
from pathlib import Path

HERE = Path(__file__).resolve().parent
OLD = HERE.parent/'bounded'
sys.path.insert(1,str(OLD))
from audit import audit,verify_group,initial
from data import NAMES,FREQ,load,encode,UNIT,Q,smape,anchored,integers,fingerprint
sys.path.insert(1,str(OLD))
from prepare import generate

ROUTES = 'PHD'
ARMS = 'GPHDFT'
FIELDS = ['frequency','length','privateAction',*[f'feature{i}' for i in range(6)],
          'gap','relative','ownSame','nearSame','nearPeer','allSame','ownDistance','nearDistance','matchedDistance']


def describe(name,network):
    # Read only the header fields of the outer evidence. The totals are the
    # receiver's own inner losses, already used to compute the private action.
    bank = [(p,v) for row in network for _,p,v,_,_ in row[5]]
    assert len(bank)==32
    for i,(_,n,p,f,totals,_) in enumerate(network):
        own = list(range(4*i,4*i+4))
        distance = [sum(abs(a-b) for a,b in zip(f,v,strict=True)) for _,v in bank]
        near = sorted(range(32),key=lambda j:(distance[j],j))[:4]
        aligned = sorted(range(32),key=lambda j:(bank[j][0]!=p,distance[j],j))[:4]
        same = lambda slots:sum(bank[j][0]==p for j in slots)
        x = [NAMES.index(name),n,p,*f,sorted(totals)[1]-min(totals),totals[0]-min(totals),
             same(own),same(near),sum(j//4!=i for j in near),same(range(32)),
             *[sum(distance[j] for j in slots) for slots in (own,near,aligned)]]
        assert len(x)==len(FIELDS)
        yield x


def training():
    panels,decisions = audit()
    payload = gzip.decompress((OLD/'scores.json.gz').read_bytes())
    stream = iter(json.loads(payload))
    train,validation = [],[]
    counts = Counter()
    for (name,_,panel),plans in zip(panels,decisions,strict=True):
        group = []
        for x,choice in zip(describe(name,panel),plans,strict=True):
            loss = next(stream)[5:10]
            d,p,h,_ = [loss[j[0]] for j in choice]
            group.append((x,[0,p-h,p-d]))
        if counts[name]<768:
            train.extend(group)
        else:
            validation.append(group)
        counts[name]+=1
    assert counts=={name:1024 for name in NAMES} and next(stream,None) is None
    return train,validation,sha256(payload).hexdigest()


def options(X):
    n = len(X)
    for j,values in enumerate(zip(*X,strict=True)):
        z = sorted(values)
        for t in sorted({z[(n*k-1)//8] for k in range(1,8)}):
            yield j,t


def fit(data):
    X,gains = zip(*data,strict=True)
    n = len(X)
    # Bit positions encode training rows, not observations in a statistical test.
    def mask(bits):
        return int(''.join('1' if b else '0' for b in bits),2)
    splits = [(j,t,mask(x[j]<=t for x in X)) for j,t in options(X)]
    offset = 10*UNIT
    bits = []
    for j in (1,2):
        ys = [v[j]+offset for v in gains]
        assert min(ys)>=0 and max(ys)<=offset*2
        bits.append([mask(y & (1<<k) for y in ys) for k in range((offset*2).bit_length())])
    def leaf(rows):
        count = rows.bit_count()
        scores = [0]+[sum((rows & part).bit_count()<<k for k,part in enumerate(route))-count*offset
                      for route in bits]
        best = max(scores)
        return best,dict(original=ROUTES[scores.index(best)],size=count,fitMicros=best)
    def visit(rows,depth):
        best,out = leaf(rows)
        if depth:
            for j,t,rule in splits:
                left = rows & rule
                right = rows ^ left
                if min(left.bit_count(),right.bit_count())<256:
                    continue
                a,l = visit(left,depth-1)
                b,r = visit(right,depth-1)
                if a+b>best:
                    best,out = a+b,dict(column=j,threshold=t,left=l,right=r)
        return best,out
    return visit((1<<n)-1,2)


def locate(tree,x):
    while 'column' in tree:
        tree = tree['left' if x[tree['column']]<=tree['threshold'] else 'right']
    return tree


def leaves(tree):
    if 'column' in tree:
        yield from leaves(tree['left'])
        yield from leaves(tree['right'])
    else:
        yield tree


def calibrate(tree,groups):
    assert len(groups)==768
    for index,leaf in enumerate(leaves(tree)):
        a = leaf['original']
        i = ROUTES.index(a)
        ds,support = [],0
        for group in groups:
            hits = [y[i] for x,y in group if locate(tree,x) is leaf]
            support+=bool(hits)
            ds.append(sum(hits))
        # mean > one SE iff sum is positive and its square exceeds
        # the sum of squares. Common factors of 1/8 and 1e-6 cancel.
        total,squared = sum(ds),sum(v*v for v in ds)
        retain = support>=32 and total>0 and total**2>squared
        leaf.update(id=index,route=a if retain else 'P',support=support,
                    validationSum=str(total),validationSquared=str(squared))


def learn():
    train,calibration,digest = training()
    gain,tree = fit(train)
    calibrate(tree,calibration)
    return dict(source=digest,columns=FIELDS,fitRows=len(train),calibrationNetworks=len(calibration),
                fitMicros=gain,tree=tree)


if __name__=='__main__':
    model = learn()
    data = json.dumps(model,indent=2)+'\n'
    path = HERE/'policy.json'
    if '--publish' in sys.argv:
        with path.open('x',newline='\n') as out:
            out.write(data)
    assert path.read_text()==data
    print(json.dumps(model['tree'],indent=2))
