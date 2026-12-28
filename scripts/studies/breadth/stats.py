"""Inference units: datasets for broad claims, unique queries within each dataset."""
from itertools import product
from math import fsum
from random import Random


def holm(pvalues):
    seen = 0.
    out = {}
    for j,k in enumerate(sorted(pvalues,key=pvalues.get)):
        seen = min(1.,max(seen,(len(pvalues)-j)*pvalues[k]))
        out[k] = seen
    return out


def exact(series):
    vals = [round(x*10**8) for x in series]
    tail = sum(abs(sum(a*b for a,b in zip(vals,s)))>=abs(sum(vals))
               for s in product((-1,1),repeat=len(vals)))
    return tail/(1<<len(vals))


def task_test(vals,seed):
    # Integer contribution for each test text across all 16 predictions.
    # Base-2 planes allow signs for every query in a single random draw.
    n = len(vals)
    positive,negative = [bytearray((n+7)//8) for _ in range(16)], [bytearray((n+7)//8) for _ in range(16)]
    for i,x in enumerate(vals):
        assert abs(x)<65536
        dest = positive if x>=0 else negative
        for bit in range(abs(x).bit_length()):
            if (abs(x)>>bit)&1:
                dest[bit][i//8] |= 1<<(i%8)
    weights = [(sign<<bit,int.from_bytes(data,"little")) for sign,planes in
               [(1,positive),(-1,negative)] for bit,data in enumerate(planes) if any(data)]
    total = sum(vals)
    assert total==sum(w*b.bit_count() for w,b in weights)
    rng = Random(seed)
    extreme = 0
    for _ in range(50000):
        chosen = rng.getrandbits(n)
        value = 2*sum(w*(chosen & mask).bit_count() for w,mask in weights)-total
        extreme += abs(value)>=abs(total)
    return (extreme+1)/50001


def bootstrap(values):
    rng = Random(4301)
    n = len(values)
    sample = sorted(fsum(values[rng.randrange(n)] for _ in values)/n for _ in range(20000))
    drop = [(fsum(values)-v)/(n-1) for v in values]
    return dict(interval=[sample[499],sample[19499]],omit=[min(drop),max(drop)])
