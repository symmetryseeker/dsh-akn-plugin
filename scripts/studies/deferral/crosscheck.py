"""Recalculate registered statistics and both hindsight limits with NumPy and SciPy."""
from itertools import product
import numpy as np
from scipy.stats import t,ttest_1samp
from learn import HERE,load,NAMES,UNIT,ARMS
from evaluate import scores
from mirror import frozen


groups,choices = frozen()
s = load(HERE/'summary.json')
n = len(groups)
score = np.array([v[5:10] for v in scores()],dtype=np.int64).reshape(n,8,5)
leaf = np.asarray([[entry[1][0] for entry in group] for group in choices])
family = np.array([g[0] for g in groups])
route = np.array([[g[1][1] for g in block] for block in choices])


def order(entry):
    (d,p,h,f),(_,_,g),(_,_,before) = entry
    return [g,p,h,d,f,before]


reads = np.array([[order(entry) for entry in group] for group in choices])
loss = np.take_along_axis(score,reads[:,:,:,0],axis=2)
peer = np.sum(reads[:,:,:,2:]//4!=np.arange(8)[None,:,None,None],axis=3)
delta = loss[:,:,1:]-loss[:,:,[0]]


def close(x,y):
    assert abs(x-y)<.00000006,(x,y)


def check(mask,v):
    assert v['n']==mask.sum()
    assert v['source']=={a:(route[mask]==a).sum() for a in 'PHD'}
    for i,arm in enumerate(ARMS):
        close(loss[mask,i].mean()/UNIT,v['smape'][arm])
        if i:
            w = v['contrasts'][arm]
            ds = delta[mask,i-1]
            close(ds.mean()/UNIT,w['mean'])
            close(np.maximum(ds,0).mean()/UNIT,w['gross'])
            close(np.maximum(-ds,0).mean()/UNIT,w['harm'])
            assert (ds>0).sum()==w['better'] and (ds<0).sum()==w['worse'] and (ds==0).sum()==w['same']


check(np.ones((n,8),bool),s['overall'])
for f in NAMES:
    check(np.tile((family==f)[:,None],(1,8)),s['frequencies'][f])
for i,part in enumerate(s['receivers']):
    check(np.tile(np.arange(8)==i,(n,1)),part)
for i,part in s['leaves'].items():
    check(leaf==int(i),part)
best = np.min(loss[:,:,1:4],axis=2).sum()
# Enumerate all 3^4 possible relabelings of the fixed tree's leaves.
global_optimum = min(np.take_along_axis(loss,np.array(idx)[leaf][:,:,None],axis=2).sum()
                     for idx in product((1,2,3),repeat=4))
for i,arm in enumerate(ARMS):
    assert s['resources'][arm]['peerCount']==np.bincount(peer[:,:,i].ravel(),minlength=5).tolist()
    if not i:
        continue
    w = s['overall']['contrasts'][arm]
    close((loss[:,:,i].sum()-best)/(8*n*UNIT),w['individualCeiling'])
    close((loss[:,:,i].sum()-global_optimum)/(8*n*UNIT),w['leafCeiling'])
    d = delta[:,:,i-1].mean(axis=1)/UNIT
    assert w['networks']==dict(better=(d>0).sum(),worse=(d<0).sum(),same=(d==0).sum())
    if np.ptp(d)==0:
        assert w['p'] is None and w['ci95'] is None and not w['passed']
        continue
    p = ttest_1samp(d,.1,alternative='greater').pvalue
    assert np.isclose(p,w['p'],rtol=1e-6,atol=1e-100)
    assert np.isclose(min(1,p*5),w['adjustedP'],rtol=1e-6,atol=1e-100)
    assert (p<.01)==w['passed']
    assert np.allclose(t.interval(.95,n-1,loc=d.mean(),scale=d.std(ddof=1)/n**.5),
                       w['ci95'],rtol=0,atol=.00000006)
print('Verified all five outcomes, groups, source counts, intervals and both bounds by exhaustive labeling')
