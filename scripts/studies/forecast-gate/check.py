"""Study 103. Label-free geometric check, no access to realized M4 outcomes."""
import json
from collections import Counter
from fractions import Fraction
from hashlib import sha256
from itertools import combinations
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
FREQ = ['Yearly','Quarterly','Monthly','Weekly','Daily','Hourly']
UNIT = 1_000_000
LIMIT = 5*UNIT
MINIMUM = UNIT//10


def independent(folder,rows):
    lock = json.loads((HERE.parent/'forecast'/'lock.json').read_bytes())
    raw = (folder/'predictions.ndjson').read_bytes().replace(b'\r\n',b'\n')
    assert sha256(raw).hexdigest()==lock['predictions.ndjson']
    for (key,bound),line in zip(rows,raw.splitlines(),strict=True):
        other,scale,plans = json.loads(line)
        assert key==other and scale>0 and len(plans)==6
        best = Fraction()
        for a,b in combinations(plans[:5],2):
            d = sum((Fraction(abs(x-y),abs(x)+abs(y))
                     for x,y in zip(a,b,strict=True) if x!=y),Fraction())
            best = max(best,d*200*UNIT/len(a))
        assert bound-1<best<=bound,(key,bound,best)
    print('Independent exact rational check passed for every prediction matrix')


def summarize(values):
    y = sorted(values)
    n = len(y)
    assert n
    # Post-hoc necessary conditions only. Scores and receipts are not read.
    capacity = sum(d for d in y if MINIMUM<d<=LIMIT)
    limit = dict(totalMicros=capacity,meanCeilingMicros=(capacity+n-1)//n,
                 minCountAtCap=1+n*MINIMUM//LIMIT,excluded=capacity<=n*MINIMUM)
    return dict(necessary=limit,n=n,low=sum(d<=MINIMUM for d in y),
                review=sum(MINIMUM<d<=LIMIT for d in y),high=sum(d>LIMIT for d in y),
                medianMicros=y[(n-1)//2],p90Micros=y[(9*n-1)//10])


def main():
    raw = (HERE/'diameters.json').read_bytes().replace(b'\r\n',b'\n')
    rows = json.loads(raw)
    assert len(rows)==len({name for name,_ in rows})==17080
    assert all(type(d)==int and 0<=d<=200*UNIT and name[1:].isdigit() for name,d in rows)
    counts, = json.loads((HERE.parent/'forecast'/'counts.json').read_bytes())
    assert Counter(name[0] for name,_ in rows)=={key[0]:counts[key]['selected'] for key in FREQ}
    if len(sys.argv)>1 and not sys.argv[1].startswith('--'):
        independent(Path(sys.argv[1]),rows)
    by = {f:summarize([d for k,d in rows if k.startswith(f[0])]) for f in FREQ}
    result = dict(digest=sha256(raw).hexdigest(),minimumMicros=MINIMUM,limitMicros=LIMIT,
                  all=summarize([d for _,d in rows]),frequencies=by)
    body = json.dumps(result,indent=2)+'\n'
    dest = HERE/'summary.json'
    if '--publish' in sys.argv:
        assert not dest.exists() and len(sys.argv)==3 and not sys.argv[1].startswith('--')
        dest.write_text(body,newline='\n')
    assert dest.read_text()==body
    print(body)


if __name__=='__main__':
    main()
