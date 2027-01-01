"""Independent vectorized realized costs, legal portfolio ceilings and paired tests."""
from itertools import combinations
import numpy as np
from scipy.stats import t, ttest_1samp
from engine import HERE, ARMS, read, locked

catalog = locked(HERE,'catalog')
rows = locked(HERE,'choices')
labels = read(HERE/'actual.json')
report = read(HERE/'summary.json')
summary = report['overall']
forecast = np.zeros((160,327),dtype=np.int64)
actual = np.zeros_like(forecast)
for j,(row,label) in enumerate(zip(rows,labels,strict=True)):
    assert row['task']==label['task']
    for key,h in row['offers'].items():
        forecast[j,int(key)] = h['forecast']
        actual[j,int(key)] = label['costs'][key]
ids = np.array([row['selected'] for row in rows])
score = actual[np.arange(160)[:,None,None],ids]
assert score.shape==(160,4,6) and score.min()>0


def bound(library):
    options = np.array([[0,*m] for m in combinations(sorted(library),3)])
    assert (forecast[:,options]>0).all()
    ranks = forecast[:,options]*327+options
    selected = ranks.min(axis=2)%327
    return actual[np.arange(160)[:,None],selected].min(axis=1)


limits = {'pooled':bound(catalog['union'])[:,None]}
for field in ['personal','mixed']:
    limits[field] = np.column_stack([bound([c['rule'] for c in w[field]]) for w in catalog['windows']])
for i,a in enumerate(ARMS[1:],1):
    comp = summary['contrasts'][a]
    base = score[:,:,i]
    delta = 100*(1-score[:,:,0]/base)
    assert (delta>0).sum()==comp['fasterNodes'] and (delta<0).sum()==comp['slowerNodes']
    for k,potential in limits.items():
        assert abs((100*(1-potential/base)).mean()-comp['ceiling'][k])<1e-7
    d = delta.mean(axis=1)
    assert abs(d.mean()-comp['mean'])<1e-7
    for j,r in enumerate(report['receivers']):
        assert abs(delta[:,j].mean()-r['contrasts'][a]['mean'])<1e-7
    for family,g in report['families'].items():
        chosen = [r['task'].startswith(family+'/') for r in rows]
        assert abs(d[chosen].mean()-g['contrasts'][a]['mean'])<1e-7
    if np.std(d)==0:
        assert comp['p'] is None and not comp['passed']
        continue
    p = ttest_1samp(d,1,alternative='greater').pvalue
    assert np.isclose(p,comp['p'],rtol=1e-6,atol=1e-200)
    assert np.isclose(min(1,p*5),comp['adjustedP'],rtol=1e-6,atol=1e-200)
    assert comp['passed']==(5*p<.05)
    ci = t.interval(.95,159,loc=d.mean(),scale=d.std(ddof=1)/len(d)**.5)
    assert np.allclose(ci,comp['ci95'],atol=1e-7,rtol=0)
print('Verified five paired tests, all groups and 15 legal portfolio bounds')
