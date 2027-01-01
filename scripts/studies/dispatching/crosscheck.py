"""Verify every actual score and recompute inference independently of score.py."""
import json
import sys
import subprocess
from pathlib import Path

import numpy as np
from scipy.stats import t,ttest_1samp
from project import HERE,TEST,ARMS,load,save
from verify import locked

root = Path(sys.argv[1])
locked(root)
assert (root/'public-lock.json').read_text()==(HERE/'lock.json').read_text()
cases,manifest = load(root)
assert manifest==json.loads((HERE/'source.json').read_bytes())['manifest']
save(root/'exact.json',cases[82:])
subprocess.run(['node',str(HERE/'exact.mjs'),str(root)],check=True)
actual = np.array(json.loads((root/'actual.json').read_bytes()))
indices = np.array([x['rows'] for x in json.loads((root/'choices.json').read_bytes())])
scores = actual[np.arange(160)[:,None,None],indices]
assert scores.shape==(160,16,6)
summary = json.loads((HERE/'summary.json').read_bytes())
count = 0
for domain,entry in [('network',summary['network']),*summary['families'].items()]:
    chosen = scores if domain=='network' else np.split(scores,2)[TEST.index(domain)]
    for i,arm in enumerate(ARMS):
        assert abs(chosen[:,:,i].mean()-entry['makespan'][arm])<1e-6
        if not i:
            continue
        pair = entry['pairs'][arm]
        improvement = 100*(1-chosen[:,:,0]/chosen[:,:,i])
        assert pair['fasterWindows']==(improvement>0).sum() and pair['slowerWindows']==(improvement<0).sum()
        if 'test' not in pair:
            continue
        count += 1
        test = pair['test']
        diffs = improvement.mean(axis=1)
        assert abs(diffs.mean()-pair['reductionPct'])<1e-7
        p = ttest_1samp(diffs,1,alternative='greater').pvalue
        assert np.isclose(p,test['p'],rtol=.0001,atol=1e-100)
        assert np.isclose(min(1,p*7),test['adjustedP'],rtol=.0001,atol=1e-100)
        assert test['passed']==(p*7<.05)
        ci = t.interval(.95,len(diffs)-1,loc=diffs.mean(),scale=diffs.std(ddof=1)/len(diffs)**.5)
        assert np.allclose(ci,test['ci95'],atol=1e-7,rtol=0)
assert count==7
print('Verified all seven paired comparisons, including small tail probabilities')
