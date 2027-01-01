"""Direct array indexing, independent network-level tests and descriptive accounting."""
import gzip
import json
import numpy as np
from scipy.stats import t,ttest_1samp
from data import OUT,NAMES,ARMS,load,UNIT


def read(key):
    return json.loads(gzip.decompress((OUT/(key+'.json.gz')).read_bytes()))


s = load(OUT/'summary.json')
groups = read('panels')
family = np.array([g[0] for g in groups])
choices = np.asarray(read('choices'))
scores = read('scores')
n = len(groups)
anchor = np.array([[r[2] for r in g[2]] for g in groups])
candidate = np.array([r[:10] for r in scores],dtype='int64').reshape(n,8,10)
flags = np.array([r[10] for r in scores]).reshape(n,8,5,2)
selected = np.concatenate((choices[:,:,:,0]+5,anchor[:,:,None],choices[:,:,[0],0]),axis=-1)
loss = np.take_along_axis(candidate,selected,axis=2)
d = loss[:,:,1:]-loss[:,:,[0]]
peers = np.sum(choices[:,:,:,2:]//4!=np.arange(8)[None,:,None,None],axis=3)
assert (np.abs(candidate[:,:,5:]-loss[:,:,[4]])<=5*UNIT).all()
assert np.array_equal(loss[:,:,4],np.take_along_axis(candidate[:,:,5:],anchor[:,:,None],axis=2)[:,:,0])


def check(x,y):
    assert abs(x-y)<.00000006,(x,y)


def check_group(mask,report):
    if not mask.any():
        assert report is None
        return
    assert report['n']==mask.sum()
    for i,arm in enumerate(ARMS):
        w = report['outputs'][arm]
        check(loss[mask,i].mean()/UNIT,w['smape'])
        delta = loss[mask,4]-loss[mask,i]
        check(np.maximum(0,delta).mean()/UNIT,w['gross'])
        check(np.maximum(0,-delta).mean()/UNIT,w['harm'])
        assert (np.abs(delta)>5*UNIT).sum()==w['beyondCap']
        assert (selected[mask,i]%5!=anchor[mask]).sum()==w['switched']
        if i<4:
            z = flags[mask][np.arange(mask.sum()),selected[mask,i]-5]
            assert (z[:,0]>0).sum()==w['clamped'] and (z[:,1]>0).sum()==w['changed']
        if i:
            c = report['contrasts'][arm]
            check(d[mask,i-1].mean()/UNIT,c['mean'])
            assert (d[mask,i-1]>0).sum()==c['better'] and (d[mask,i-1]<0).sum()==c['worse']
            check((loss[mask,i]-candidate[mask,5:].min(axis=1)).mean()/UNIT,c['ceiling'])


check_group(np.ones((n,8),bool),s['overall'])
for f in NAMES:
    check_group(np.tile((family==f)[:,None],(1,8)),s['frequencies'][f])
for i,w in enumerate(s['receivers']):
    check_group(np.tile(np.arange(8)==i,(n,1)),w)
for i,w in enumerate(s['byPeerReads']):
    check_group(peers[:,:,0]==i,w)
for i,a in enumerate(ARMS[:4]):
    assert peers[:,:,i].sum()==s['resources']['policies'][a]['peerReads']
for j,a in enumerate(ARMS[1:]):
    w = s['overall']['contrasts'][a]
    network = d[:,:,j].mean(axis=1)/UNIT
    assert w['networks']==dict(better=(network>0).sum(),worse=(network<0).sum(),same=(network==0).sum())
    p = ttest_1samp(network,.10,alternative='greater').pvalue
    assert np.isclose(p,w['p'],rtol=1e-6,atol=1e-200)
    assert np.isclose(min(1,p*5),w['adjustedP'],rtol=1e-6,atol=1e-200)
    assert w['passed']==(5*p<.05)
    assert np.allclose(t.interval(.95,n-1,loc=network.mean(),scale=network.std(ddof=1)/np.sqrt(n)),
                       w['ci95'],rtol=0,atol=.00000006)
print('Verified all contrasts, costs, group summaries, five upper bounds and risk invariants')
