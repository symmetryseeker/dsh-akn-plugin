"""Independent path enumeration and SciPy inference using the frozen records."""
from itertools import product
import numpy as np
from scipy.stats import t,ttest_1samp
from dataset import HERE, locked, read, ARMS

forest = locked(HERE,'forest')
choices = locked(HERE,'choices')
actual = read(HERE/'actual.json')
summary = read(HERE/'summary.json')
out = []
for item,scores,decisions in zip(forest,actual,choices,strict=True):
    result = []
    for tree,values,group in zip(item['trees'],scores,decisions,strict=True):
        def best(path):
            i,indices = 1,[1]
            for b in path:
                if tree[2*i] is None:
                    break
                i = 2*i+int(b and tree[2*i+1] is not None)
                indices.append(i)
            return min(indices,key=lambda j:tree[j][0])
        # Enumerate all binary strings instead of inheriting the best parent.
        costs = []
        for c in group:
            selected = best(list(map(int,c['path'])))
            assert selected==c['best']
            costs.append(values[selected])
        floor = min(values[best(p)] for p in product([0,1],repeat=6))
        result.append(costs+[scores[0][decisions[0][4]['best']],values[1],floor])
    out.append(result)
data = np.array(out)
assert data.shape==(160,4,8)
for i,a in enumerate(ARMS[1:],1):
    s = summary['overall']['contrasts'][a]
    gain = 100*(1-data[:,:,0]/data[:,:,i])
    upper = 100*(1-data[:,:,-1]/data[:,:,i])
    assert abs(gain.mean()-s['mean'])<1e-7
    assert abs(upper.mean()-s['ceiling'])<1e-7
    assert (gain<0).sum()==s['slowerNodes'] and (gain>0).sum()==s['fasterNodes']
    if a=='I':
        continue
    y = gain.mean(axis=1)
    if np.std(y)==0:
        assert s['p'] is None and not s['passed']
        continue
    p = ttest_1samp(y,1,alternative='greater').pvalue
    assert np.isclose(p,s['p'],atol=1e-200,rtol=1e-6)
    assert np.isclose(min(1,p*5),s['adjustedP'],atol=1e-200,rtol=1e-6)
    assert s['passed']==(p<.01)
    ci = t.interval(.95,159,loc=y.mean(),scale=y.std(ddof=1)/len(y)**.5)
    assert np.allclose(ci,s['ci95'],rtol=0,atol=1e-7)
print('Independently checked 40,960 branch strings, all ceilings and five tests')
