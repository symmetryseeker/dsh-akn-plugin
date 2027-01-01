"""Independent vectorized aggregation of committed study 102 actions and losses."""
import numpy as np
from scipy.stats import t,ttest_1samp
from common import HERE, load, FREQ, ARMS

rows = load(HERE/'panels.json')
choices = np.array(load(HERE/'choices.json'),dtype=np.int64)
report = load(HERE/'summary.json')
n = len(rows)
assert n==report['networks'] and choices.shape==(n,8,4,5)
scores = np.array(load(HERE/'losses.json'),dtype=np.int64).reshape(n,8,6)
actions = np.concatenate([choices[:,:,:,0],np.zeros((n,8,1),int),np.full((n,8,1),5,int)],axis=2)
loss = np.take_along_axis(scores,actions,axis=2)
observed = loss[:,:,1:]-loss[:,:,[0]]
family = np.array([r[0] for r in rows])
overlap = np.array([[int(h[1] < 4*FREQ[f][0]+max(4,2*FREQ[f][1])) for h in panel] for f,_,panel in rows])


def close(x,y):
    assert abs(x-y)<.00000006,(x,y)


def check(mask,r):
    if not mask.any():
        assert r is None
        return
    assert r['n']==mask.sum()
    for a,k in enumerate(ARMS):
        close(loss[mask,a].mean()/1e6,r['scores'][k])
        if a:
            w = r['contrasts'][k]
            d = observed[mask,a-1]
            close(d.mean()/1e6,w['mean'])
            assert (d<0).sum()==w['worse'] and (d>0).sum()==w['better'] and (d==0).sum()==w['same']
            close((loss[mask,a]-scores[mask,:5].min(axis=1)).mean()/1e6,w['ceiling'])


check(np.ones((n,8),bool),report['overall'])
for f in FREQ:
    check(np.tile((family==f)[:,None],(1,8)),report['frequencies'][f])
for k in range(8):
    check(np.tile(np.arange(8)==k,(n,1)),report['receivers'][k])
for k in range(2):
    check(overlap==k,report['overlap'][k])
for k in range(5):
    check(actions[:,:,0]==k,report['byDAction'][k])
for j,a in enumerate(ARMS[1:]):
    w = report['overall']['contrasts'][a]
    diff = observed[:,:,j]
    net = diff.mean(axis=1)/1e6
    assert w['networks']==dict(better=(net>0).sum(),worse=(net<0).sum(),same=(net==0).sum())
    p = ttest_1samp(net,.10,alternative='greater').pvalue
    assert np.isclose(p,w['p'],rtol=1e-6,atol=1e-200)
    assert np.isclose(min(p*5,1),w['adjustedP'],rtol=1e-6,atol=1e-200)
    assert w['passed']==(p<.01)
    assert np.allclose(t.interval(.95,n-1,loc=net.mean(),scale=net.std(ddof=1)/np.sqrt(n)),
                       w['ci95'],rtol=0,atol=6e-8)
    close(np.mean([net[family==f].mean() for f in FREQ]),w['equalFrequency'])
    for f in FREQ:
        close(net[family!=f].mean(),w['without'][f])
    if a in 'PH':
        b = report['postHocBounds'][a]
        harms = -np.sort(diff[diff<0])
        total = sum(diff.ravel().tolist())
        close(diff[diff>0].sum()/diff.size/1e6,b['upside'])
        close(harms.sum()/diff.size/1e6,b['downside'])
        need = diff.size*100000-total
        close(need/harms.sum(),b['minHarmFractionAtFullUpside'])
        v = np.flatnonzero(np.r_[0,np.cumsum(harms)]>need)
        assert (v[0] if len(v) else None)==b['minVetoes']
print('All five tests, grouped estimates, omission checks and both substitution bounds agree')
