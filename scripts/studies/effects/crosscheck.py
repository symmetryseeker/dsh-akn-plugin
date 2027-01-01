"""Independent vectorized recomputation against the source reward columns."""
import json
import sys
from pathlib import Path

import numpy as np
from scipy.stats import t
from check_routes import frozen
from project import HERE, SIZES, HELD, DOMAINS, matrix

old,root = map(Path,sys.argv[1:3])
assert (root/'public-lock.json').read_text()==(HERE/'lock.json').read_text()
choices,_,routes,_ = frozen(old,root)
summary = json.loads((HERE/'summary.json').read_bytes())
reward = []
for d,n in enumerate(SIZES):
    ys = [[s['reward_info']['reward']==1 for s in runs] for runs in matrix(old,d)]
    reward.extend(ys[n//4:])
reward = np.array(reward)
idx = np.arange(len(choices))[:,None,None]
raw = np.array([x[3] for x in choices])
private = np.array([x[2] for x in choices])[:,:,None]
leader = np.array([x[2][x[1]] for x in choices])[:,None,None]
proposals = np.array(routes)
arms = dict(D=raw[:,:,:,0], R=raw[:,:,:,1], P=private, B=leader,
            N=proposals[:,:,:,0], S=proposals[:,:,:,1], T=proposals[:,:,:,2])
base = reward[idx,arms['R']]
utility = {}
for name,index in arms.items():
    hit = np.broadcast_to(reward[idx,index],base.shape)
    gains,losses = hit & ~base,base & ~hit
    u = gains.astype(int)-2*losses.astype(int)
    utility[name] = 100*u.mean(axis=(1,2))
    for d,domain in enumerate([*DOMAINS,'overall']):
        sel = slice(sum(HELD[:d]),sum(HELD[:d+1])) if d<3 else slice(None)
        spec = summary['domains'][domain] if d<3 else summary['network']
        row = spec['arms'][name]
        assert row['gains']==gains[sel].sum() and row['losses']==losses[sel].sum()
        assert abs(row['successPct']-100*hit[sel].mean())<1e-6
        assert abs(row['utility100']-utility[name][sel].mean())<1e-6

for k,test in summary['contrasts'].items():
    v = utility['T']-utility[k]
    assert abs(test['delta100']-v.mean())<1e-7
    assert test['positive']==(v>0).sum() and test['negative']==(v<0).sum()
    ci = t.interval(1-.05/6,len(v)-1,loc=v.mean(),scale=v.std(ddof=1)/np.sqrt(len(v)))
    assert np.allclose(ci,test['interval'],rtol=0,atol=1e-7)
assert len(summary['contrasts'])==6
print('Verified seven arms, three domains, six task intervals and all transition totals')
