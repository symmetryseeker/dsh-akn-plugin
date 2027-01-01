"""Independent raw-label audit of published arm totals and prespecified tests."""
import json
from pathlib import Path
import sys
import numpy as np
from scipy.stats import ttest_1samp, t
from archive import HERE,check,check_lock,FILES


def verify(root):
    check_lock(root)
    report=json.loads((HERE/'summary.json').read_bytes())
    data=json.loads((root/'decisions.json').read_bytes())
    y=None
    for f in FILES:
        lo=f.startswith('human')
        raw=np.loadtxt(root/'arch'/'cifar10h'/f,delimiter=',',usecols=-1 if lo else 0)-lo
        if y is not None:
            np.testing.assert_array_equal(y,raw)
        y=raw
    for j,m in enumerate(['DenseNet','r_low_acc','PreResNet','ResNet']):
        group=report['receivers'][m]
        row=np.array([r for i,b,r in data if i==j],dtype=float)
        keys=row[:,:,0].astype(int)
        np.testing.assert_array_equal(np.sort(keys.ravel()),np.arange(10000))
        answers=row[:,:,3:]
        success=(answers==y[keys,None]).astype(int)
        check(success.shape==(100,100,8),'missing answers')
        for a,method in enumerate('CGLQFUAD'):
            counts=group['arms'][method]
            check(success[:,:,a].sum()==counts['correct'],'accuracy')
            check(np.isnan(answers[:,:,a]).sum()==counts['held'],'abstention')
            if method not in 'CGLQ':
                continue
            r=group['tests'][method]
            d=success[:,:,-1]-success[:,:,a]
            check((d>0).sum()==r['gain'] and (d<0).sum()==r['loss'],'paired transitions')
            effect=d.sum(axis=1)
            p=ttest_1samp(effect,.20,alternative='greater').pvalue
            err=effect.std(ddof=1)/10
            np.testing.assert_allclose(r['ci95'],t.interval(.95,99,loc=effect.mean(),scale=err),
                                       rtol=0,atol=1e-8)
            np.testing.assert_allclose(p,r['p'],rtol=1e-7,atol=0)
            check(r['passed']==(p<.05/16),'decisions')
    print('All 32 arm totals and 16 paired contrasts match the raw targets and SciPy')


if __name__=='__main__':
    verify(Path(sys.argv[1]))
