"""Feedback audit for one historical window. No held-out outcomes or new inference."""
from collections import Counter
from functools import lru_cache
from hashlib import sha256
from itertools import product
from math import comb
from pathlib import Path
from random import Random
import gzip
import json
import sys

HERE=Path(__file__).resolve().parent
INPUT=HERE.parent/'streams'/'cal.gz'
DIGEST='89cc052ee219c17077dfeb13fe28c7fcf2b39049e9982376818a2d74e689f6c9'
LIMIT=10*160


def gap(p,t,s,y):
    """Thousandths of utility. Subtract T from S, always anchored to P."""
    def value(z):
        return (1000*(p!=y and z==y) - 1500*(p==y and z!=y) - 10*(z!=p))
    return value(s)-value(t)-1


@lru_cache(maxsize=8192)
def support(p,t,s):
    return tuple(sorted({gap(p,t,s,c) for c in range(62)}))


def sums(values):
    parts=[0]
    for v in values:
        parts += [u+v for u in parts]
    return parts


def bounds(lo,hi):
    """Lower certificate, optimistic ceiling and first lower witness; unscaled."""
    assert len(lo)==len(hi) and 0<len(lo)<=12 and all(a<=b for a,b in zip(lo,hi))
    left,right=sums(lo),sums(hi)
    # Sum over the complement is the total less the sum over the chosen streams.
    lower=[min(a,b-right[-1]) for a,b in zip(left,right)]
    upper=max(min(b,a-left[-1]) for a,b in zip(left,right))
    best=max(lower)
    return best,upper,lower.index(best)


def rank(row,lo,hi):
    i,options,j=row
    widths=[]
    for x in options:
        l,u=lo.copy(),hi.copy()
        l[i]+=x-options[0]
        u[i]+=x-options[-1]
        a,b,_=bounds(l,u)
        widths.append(b-a)
    # In the locked 62-way problem each nonconstant support has three values.
    assert len(widths)==3
    return max(widths),sum(widths),options[0]-options[-1],j


def audit(visible, reveal, active):
    """The chooser only sees sets of possible differences and queried answers."""
    low,high=[0]*5,[0]*5
    pending={}
    for j,options in enumerate(visible):
        i=j%5
        low[i]+=options[0]
        high[i]+=options[-1]
        if len(options)>1:
            pending[j]=(i,options,j)
    count=0
    history=[]
    while True:
        lower,upper,mask=bounds(low,high)
        assert lower<=upper
        if lower>LIMIT or upper<=LIMIT:
            return dict(yes=lower>LIMIT,trace=history,low=lower,high=upper,mask=mask,
                        probes=count,remaining=len(pending))
        if active:
            types={}
            for i,options,j in pending.values():
                types.setdefault((i,options),(i,options,j))
            count+=3*len(types)
            i,options,j=min(types.values(),key=lambda x:rank(x,low,high))
        else:
            i,options,j=min(pending.values(),key=lambda x:(x[1][0]-x[1][-1],x[2]))
        del pending[j]
        v=reveal(j)
        assert v in options
        history.append(j)
        low[i]+=v-options[0]
        high[i]+=v-options[-1]


def score(receivers):
    # All decision-making ends before the full-information checks.
    totals=[]
    for raw in receivers:
        obs=[support(*row[:3]) for row in raw]
        def reveal(k):
            return gap(*raw[k])
        w=audit(obs,reveal,False)
        a=audit(obs,reveal,True)
        full=[sum(reveal(j) for j in range(i,160,5)) for i in range(5)]
        best=sum(max(0,x) for x in full)-max(0,sum(full))
        for entry in (w,a):
            assert entry['low']<=best<=entry['high']
            assert entry['yes']==(best>LIMIT)
            achieved=sum(v for i,v in enumerate(full) if entry['mask']>>i&1)-max(sum(full),0)
            assert achieved>=entry['low']
            if entry['yes']:
                assert achieved>LIMIT
        totals.append(dict(W=w,A=a,complete=best))
    return totals


def report(rows):
    assert len(rows)==100
    diffs=[len(x['W']['trace'])-len(x['A']['trace']) for x in rows]
    pools=[sum(diffs[i:i+4])/4 for i in range(0,100,4)]
    m=sum(pools)/25
    k=sum(v>5 for v in pools)
    p=sum(comb(25,i) for i in range(k,26))/2**25
    leave=[(sum(pools)-v)/24 for v in pools]
    rng=Random(5001)
    boot=sorted(sum(pools[rng.randrange(25)] for _ in range(25))/25 for _ in range(20000))
    pairs={a:sum(len(x[a]['trace']) for x in rows) for a in ('W','A')}
    certain=Counter(x['A']['yes'] for x in rows)
    return dict(pools=pools,mean=m,above5=k,positivePools=sum(v>0 for v in pools),p=p,
                interval=[boot[499],boot[19499]],deletion=[min(leave),max(leave)],
                passed=p<0.05 and m>5 and min(leave)>0,
                saved=sum(v>0 for v in diffs),same=diffs.count(0),extra=sum(v<0 for v in diffs),
                minSaving=min(diffs),maxSaving=max(diffs),positive=certain[True],negative=certain[False],
                informative=sum(len(x['W']['trace'])+x['W']['remaining'] for x in rows),
                queries=pairs,lookahead=sum(x['A']['probes'] for x in rows))


def main():
    data=INPUT.read_bytes()
    assert sha256(data).hexdigest()==DIGEST
    raw=gzip.decompress(data)
    assert len(raw)==64000 and max(raw)<62
    # Archive is stream major. Use t-major indexing so that j=5*t+i breaks ties.
    rows=[]
    for start in range(0,len(raw),640):
        block=raw[start:start+640]
        rows.append([tuple(block[i:i+4]) for t,s in product(range(32),range(5))
                     for i in [4*(32*s+t)]])
    records=score(rows)
    stats=report(records)
    for name,obj in [('summary',stats),('trace',records)]:
        path=HERE/(name+'.json')
        if '--record' in sys.argv:
            with path.open('x',encoding='utf8',newline='\n') as out:
                out.write(json.dumps(obj,indent=2 if name=='summary' else None)+'\n')
        else:
            assert json.loads(path.read_bytes())==obj
    print(stats)


if __name__=='__main__':
    main()
