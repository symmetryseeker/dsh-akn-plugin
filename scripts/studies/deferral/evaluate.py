"""Open M3 test suffixes only after publication of the policy and allocations."""
import gzip
import json
import sys
from decimal import Decimal
from pathlib import Path
from learn import HERE,NAMES,FREQ,UNIT,Q,load,integers,smape,encode
from build import series
from mirror import frozen,matrices


def scores():
    return json.loads(gzip.decompress((HERE/'scores.json.gz').read_bytes()))


def evaluate(root):
    assert load(root/'public-lock.json')==load(HERE/'lock.json')
    panels,_ = frozen(root)
    stream = matrices(root,panels)
    output = []
    for name in NAMES:
        h,_ = FREQ[name]
        selected = [row for freq,_,group in panels if freq==name for row in group]
        ids = {r[0] for r in selected}
        truth = {key:tuple(Decimal(v) for v in fields.rsplit(',',h)[1:])
                 for key,fields in series(root,name) if key in ids}
        assert set(truth)==ids
        for key,_,p,*_ in selected:
            idx,scale,unbounded,bounded,flags = next(stream)
            assert key==idx and len(truth[key])==h and all(x.is_finite() for x in truth[key])
            y,den = integers(truth[key])
            def losses(rows,q):
                return [smape([v*scale*q for v in y],[v*den for v in row]) for row in rows]
            before,after = losses(unbounded,1),losses(bounded,Q)
            assert before[p]==after[p] and max(abs(z-before[p]) for z in after)<=5*UNIT
            output.append([*before,*after,flags])
    assert next(stream,None) is None
    if '--publish' in sys.argv:
        with (HERE/'scores.json.gz').open('xb') as file:
            file.write(gzip.compress(encode(output).encode(),mtime=0))
    assert scores()==output
    print('Verified',len(output)*10,'M3 scores and all projection limits')


if __name__=='__main__':
    evaluate(Path(sys.argv[1]))
