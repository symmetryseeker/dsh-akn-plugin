"""Independently verify all percentages, ceilings, paired tests and returned scripts."""
from itertools import product
import numpy as np
from scipy.stats import t,ttest_1samp
from base import HERE, ARMS, locked, read

forest = locked(HERE,'forest')
choices = locked(HERE,'choices')
actual = read(HERE/'actual.json')['rows']
summary = read(HERE/'summary.json')['overall']
for item in forest:
    states = item['states']
    index = 1
    returns = {}
    def replay(prefix,current,incumbent):
        global index
        if len(prefix)==3:
            returns[prefix] = incumbent
            return
        for mode in range(3):
            here,best = current,incumbent
            for _ in range(6):
                assert states[index][:2]==[here,mode]
                if states[index][2]<states[best][2]:
                    best = index
                here = index
                index += 1
            replay(prefix+(mode,),here,best)
    replay((),0,0)
    assert index==235
    assert [returns[k] for k in product(range(3),repeat=3)]==item['terminal'][:27]
    incumbent = here = 0
    for _ in range(6):
        eligible = []
        for mode in range(3):
            assert states[index][:2]==[here,mode]
            if states[index][3]==1:
                eligible.append((states[index][2],index))
            index += 1
        here = min(eligible)[1] if eligible else index-3
        if states[here][2]<states[incumbent][2]:
            incumbent = here
    assert item['terminal'][-1]==incumbent

times = np.array([h['costs'] for h in actual])
start = np.array([h['initial'][0] for h in actual])
selected = np.array([[d['indices'] for d in group] for group in choices])
score = times[np.arange(160)[:,None,None],selected]
assert score.shape==(160,4,8)
all_best = times[:,:27].min(axis=1)[:,None]
pure = times[:,[0,13,26]].min(axis=1)[:,None]
for i,a in enumerate(ARMS):
    base = score[:,:,i]
    improvement = 100*(1-base/start[:,None])
    assert abs(improvement.mean()-summary['fromSharedStart'][a])<1e-7
    if a=='D':
        continue
    s = summary['comparisons'][a]
    gain = 100*(1-score[:,:,0]/base)
    assert (gain>0).sum()==s['fasterNodes'] and (gain<0).sum()==s['slowerNodes']
    assert abs(gain.mean()-s['mean'])<1e-7
    for key,best in [('ceiling',all_best),('pureCeiling',pure)]:
        assert abs((100*(1-best/base)).mean()-s[key])<1e-7
    d = gain.mean(axis=1)
    if np.std(d)==0:
        assert not s['passed'] and s['p'] is None
        continue
    p = ttest_1samp(d,1,alternative='greater').pvalue
    assert np.isclose(p,s['p'],rtol=1e-6,atol=1e-200)
    assert np.isclose(min(1,7*p),s['adjustedP'],rtol=1e-6,atol=1e-200)
    assert s['passed']==(7*p<.05)
    ci = t.interval(.95,159,loc=d.mean(),scale=d.std(ddof=1)/np.sqrt(160))
    assert np.allclose(ci,s['ci95'],atol=1e-7,rtol=0)
print('Independently verified 27 scripts plus greedy, seven tests and all 14 ceilings')
