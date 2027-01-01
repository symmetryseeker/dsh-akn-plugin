"""Independent end-to-end check, for use after the decision lock is public."""
import json
import sys
from pathlib import Path
import numpy as np
from scipy.stats import t, ttest_1samp
from archive import HERE, LEVELS, STATES, order, records, CLASSES, digest

root = Path(sys.argv[1])
lock = json.loads((HERE/'lock.json').read_bytes())
assert digest(root/'decisions.json') == lock['decisions']
actions = json.loads((root/'decisions.json').read_bytes())
truth = {k:CLASSES.index(v[0]) for k,v in records(root,'panel',['image_category'])}
y = np.array([truth[k] for k in order(root)[800:]])
summary = json.loads((HERE/'summary.json').read_bytes())
arms = dict(C='current', V='plurality', U='majority', R='limited', F='fixed', K='pooled', D='reopened')
for state in STATES:
    rows = [r for s,_,group in actions if s==state for r in group]
    correct = {a:np.array([r[key] for r in rows])==y for a,key in arms.items()}
    votes = np.array([r['votes'] for r in rows])
    result = summary['states'][state]
    for level,block in [(None,result),*result['levels'].items()]:
        pick = np.ones(len(rows),dtype=bool) if not level else np.tile(LEVELS,1000)==int(level)
        assert block['votes']==votes[pick].sum() and block['reads']==np.count_nonzero(votes[pick])
        assert block['correct']=={a:c[pick].sum() for a,c in correct.items()}
        for a,pair in block['contrasts'].items():
            delta = correct['D'][pick].astype(int) - correct[a][pick]
            assert (delta==1).sum()==pair['gains'] and (delta==-1).sum()==pair['losses']
            assert abs(delta.mean()*100-pair['deltaPP'])<1e-8
            if level:
                continue
            test = pair['test']
            d = 100*delta.reshape(100,40).mean(axis=1)
            if d.std()==0:
                assert not test['passed'] and test['p'] is None
                continue
            p = ttest_1samp(d,.25,alternative='greater').pvalue
            assert np.isclose(test['p'],p,rtol=1e-4,atol=1e-12)
            assert test['passed']==(p<.00625)
            assert np.isclose(test['adjustedP'],min(1,p*8),rtol=1e-4,atol=1e-11)
            ci = t.interval(.95,99,loc=d.mean(),scale=d.std(ddof=1)/10)
            assert np.allclose(ci,test['ci95'],rtol=0,atol=1e-8)
    print(state,'verified counts, corrections, regressions, intervals and tests')
