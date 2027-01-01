"""Independent SciPy inference using the raw rewards, not the released counts."""
import json
import sys
from pathlib import Path

import numpy as np
from scipy.stats import t, ttest_1samp
from archive import HERE, SIZES, MODELS, matrix
from verify import locked

root = Path(sys.argv[1])
lock = locked(root)
assert (root/'public-lock.json').read_text()==(HERE/'lock.json').read_text()
summary = json.loads((HERE/'summary.json').read_bytes())
choices = json.loads((root/'choices.json').read_bytes())
answers = []
for domain,n in enumerate(SIZES):
    rewards = np.array([[r['reward_info']['reward']==1 for r in row] for row in matrix(root,domain)])
    dev = rewards[:n//4].reshape(-1,3,4).sum(axis=(0,2))
    assert list(dev)==[h['wins'] for h in lock['history'][domain]]
    answers.extend(rewards[n//4:])
truth = np.asarray(answers)
index = np.arange(len(truth))[:,None,None]
panels = np.array([x[3] for x in choices])
private = np.array([x[2] for x in choices])
delegate = np.array([x[2][x[1]] for x in choices])
hits = {a:truth[index,panels[:,:,:,i]] for i,a in enumerate('DRF')}
hits['P'] = np.broadcast_to(truth[index,private[:,:,None]],hits['D'].shape)
hits['B'] = np.broadcast_to(truth[index,delegate[:,None,None]],hits['D'].shape)
novel = panels[:,:,:,3].astype(bool)
r = summary['network']
assert r['novelGain']==(novel & hits['D'] & ~hits['R']).sum()
assert r['novelLoss']==(novel & ~hits['D'] & hits['R']).sum()
for m in [None,0,1,2]:
    stats = r if m is None else summary['receivers'][MODELS[m]]
    sub = {a:x.reshape(len(x),-1) if m is None else x[:,m,:] for a,x in hits.items()}
    for a,x in sub.items():
        assert abs(100*x.mean()-stats['successPct'][a])<1e-6
        if a=='D':
            continue
        pair = stats['pairs'][a]
        assert pair['gains']==(sub['D'] & ~x).sum() and pair['losses']==(~sub['D'] & x).sum()
        if 'test' not in pair:
            continue
        test = pair['test']
        d = 100*(sub['D'].astype(float)-x).mean(axis=1)
        if d.std()==0:
            assert test['p'] is None and not test['passed']
            continue
        p = ttest_1samp(d,1,alternative='greater').pvalue
        assert np.isclose(p,test['p'],rtol=.0001,atol=1e-12)
        assert np.isclose(min(1,7*p),test['adjustedP'],rtol=.0001,atol=1e-11)
        assert test['passed']==(7*p<.05)
        ci = t.interval(.95,len(d)-1,loc=d.mean(),scale=d.std(ddof=1)/len(d)**.5)
        assert np.allclose(ci,test['ci95'],rtol=0,atol=1e-8)
print('Verified calibration counts, selected outcomes, gains, losses, intervals and seven tests')
