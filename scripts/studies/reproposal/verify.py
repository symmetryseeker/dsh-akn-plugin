"""Independent NumPy reconstruction of calibration, ordering, decisions and sensitivity."""
import json
import sys
from itertools import product
from pathlib import Path

import numpy as np
from scipy.special import log_softmax
from scipy.stats import t
from archive import HERE, STATES, LEVELS, digest

root = Path(sys.argv[1])


def load(name):
    return json.loads((root / (name+'.json')).read_bytes())


lock = json.loads((HERE / 'lock.json').read_bytes())
for part in ['requests', 'decisions']:
    assert digest(root / (part+'.json')) == lock[part]
requests, decisions = load('requests'), load('decisions')
assert len(requests) == len(decisions) == 200
dev, inputs, panels = load('calibration'), load('inputs'), np.array(load('panels'))
assert 2.544161 < t.isf(.05/8, 99) < 2.544162
for i, state in enumerate(STATES):
    logp = np.log(np.maximum(np.sum(dev['reports'][state], axis=1), 1)/5e6)
    counts = np.array(dev['votes'])
    loss = {}
    for a, b in product([.25,.5,1,2,4], [0,.25,.5,1,2,4]):
        loss[a,b] = -log_softmax(a*logp+b*counts, axis=1)[np.arange(800),dev['y']]

    def fit(rows):
        return min(loss, key=lambda w: (np.floor(loss[w][rows].sum()*1e6+.5), w))

    pooled = fit(slice(None))
    weights = np.array([fit(slice(j,None,4)) for j in range(4)])
    spec = lock['params'][state]
    assert pooled == (spec['pooled']['model'], spec['pooled']['vote'])
    assert spec['contexts'] == [dict(context=c, weights=dict(model=a,vote=b))
                                 for c,(a,b) in zip(LEVELS,weights)]
    scores = np.sum(inputs[state], axis=1)
    ranking = np.argsort(-scores, axis=1, kind='stable')
    diff = -np.diff(np.take_along_axis(scores,ranking[:,:2],axis=1),axis=1)
    schedule = np.argsort(diff.reshape(100,40),axis=1,kind='stable')[:,:10] + 40*np.arange(100)[:,None]
    checked = np.zeros(4000, dtype=bool)
    checked[schedule] = True
    votes = panels * checked[:,None]
    lp = np.log(np.maximum(scores,1)/5e6)
    a, b = np.tile(weights,(1000,1)).T
    current = ranking[:,0]

    def winner(values, size=16):
        rank = ranking[:,:size]
        utility = np.take_along_axis(values,rank,axis=1)
        return rank[np.arange(4000),utility.argmax(axis=1)]

    def fused(a,b):
        return np.floor((lp*a + votes*b)*1e6 + .5)

    values = fused(a[:,None],b[:,None])
    plurality = winner(votes)
    expected = dict(current=current, plurality=plurality,
                    majority=np.where(2*votes.max(axis=1)>votes.sum(axis=1),plurality,current),
                    limited=winner(values,2), fixed=winner(fused(1,1)),
                    pooled=winner(fused(*pooled)), reopened=winner(values),
                    context=np.tile(LEVELS,1000), votes=votes.sum(axis=1), item=np.arange(4000))
    for k in expected:
        if k not in ('item','votes','context'):
            expected[k] = np.where(checked,expected[k],current)
    for j in range(100):
        assert requests[i*100+j] == [state,j,schedule[j].tolist()]
        st, index, rows = decisions[i*100+j]
        assert (st,index) == (state,j) and len(rows) == 40
        for pos,row in enumerate(rows,40*j):
            assert row == {k:int(x[pos]) for k,x in expected.items()}
    for arm, diagnostic in lock['diagnostics'][state].items():
        caps = (expected['reopened'] != expected[arm]).reshape(100,40).sum(axis=1)
        assert diagnostic['gainCap'] == caps.sum()
        assert diagnostic['activeBatches'] == np.count_nonzero(caps)
    print(state, 'verified 100 requests lists, 4,000 decisions and 5 calibration fits')
