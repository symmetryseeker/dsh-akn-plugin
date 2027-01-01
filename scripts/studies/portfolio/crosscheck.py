"""Check the paired inference with SciPy and both ceilings via direct enumeration."""
from itertools import product
import numpy as np
from scipy.stats import t, ttest_1samp
from inputs import HERE, ARMS, SIZES
from audit import locked, read

choices = locked(HERE,'choices')
summary = read(HERE/'summary.json')
actual = np.array(read(HERE/'verified.json')['actual'])
forecast = np.array([c['forecast'] for c in choices])
ids = np.array([c['rows'] for c in choices])
score = actual[np.arange(900)[:,None,None],ids]
assert score.shape==(900,16,6)
shape = np.array([c['features'][:2] for c in choices])//10
for j,a in enumerate(ARMS[1:],1):
    d = 100*(score[:,:,j]-score[:,:,0])/score[:,:,j]
    pair = summary['overall']['pairs'][a]
    assert pair['faster']==(d>0).sum() and pair['slower']==(d<0).sum()
    cell = []
    for n,m in product(SIZES,repeat=2):
        values = d[(shape==[n,m]).all(axis=1)]
        assert values.shape==(25,16)
        assert abs(values.mean()-summary['cells'][f'{n}x{m}']['pairs'][a]['mean'])<1e-7
        cell.append(values.mean())
    test = summary['tests'][a]
    assert abs(np.mean(cell)-test['mean'])<1e-7
    if np.std(cell)==0:
        assert test['p'] is None and not test['passed']
        continue
    p = ttest_1samp(cell,1,alternative='greater').pvalue
    assert np.isclose(p,test['p'],atol=1e-100,rtol=1e-7)
    assert np.isclose(min(1,5*p),test['adjustedP'],atol=1e-100,rtol=1e-7)
    assert test['passed']==(p<.01)
    ci = t.interval(.95,35,loc=np.mean(cell),scale=np.std(cell,ddof=1)/6)
    assert np.allclose(ci,test['ci95'],rtol=0,atol=1e-7)

strict, loose = [], []
for r in range(4):
    sources = np.array(sorted({tuple(sorted((r,*xs))) for xs in product(range(4),repeat=3)}))
    assert sources.shape==(20,4)
    idx = 4*sources[:,None,:]+(np.arange(4)[:,None]+np.arange(4))%4
    # Encode all tie priorities into the low five bits, independently of review().
    keys = forecast[:,idx]*32+(idx//4!=r)*16+idx
    selected = keys.min(axis=3)%16
    best = actual[np.arange(900)[:,None,None],selected]
    base = score[:,None,4*r:4*r+4,1]
    gain = 100*(base-best)/base
    strict.append(gain.mean(axis=2).max(axis=1))
    loose.append(gain.max(axis=1).mean(axis=1))
for name,rows in [('ceiling',strict),('perRotationCeiling',loose)]:
    assert abs(np.mean(rows)-summary['overall'][name])<1e-7
print('Checked five paired contrasts, 36 cells and both allocation ceilings')

# Check the deterministic 31-cell certificate directly with floating-point arrays.
certificate = read(HERE/'certificate.json')
assert (175/31)**.5 < 2.4 < t.isf(.01,35)
gains = 100*(1-actual.min(axis=1)/score[:,0,4])
caps = sorted(gains[(shape==[n,m]).all(axis=1)].mean() for n,m in product(SIZES,repeat=2))
assert np.allclose(caps,[row['upper'] for row in certificate['cells']],rtol=0,atol=1.01e-9)
assert abs(np.mean(caps[:31])-certificate['upperOnLowerEndpoint'])<1.01e-9
assert (np.mean(caps[:31])<=1)==certificate['excluded']
print('Checked the certificate using SciPy and NumPy')
