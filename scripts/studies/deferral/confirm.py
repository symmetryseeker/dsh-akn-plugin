"""Independent vectorized exhaustive search and floating point validation."""
import os
os.environ['OPENBLAS_NUM_THREADS']='1'
os.environ['MKL_NUM_THREADS']='1'
import numpy as np
import json
import gzip
from learn import OLD,HERE,NAMES,load,ROUTES


def old(key):
    return json.loads(gzip.decompress((OLD/(key+'.json.gz')).read_bytes()))


def confirm():
    model = load(HERE/'policy.json')
    panels = old('panels')
    chosen = np.array(old('choices'))[:,:,:3,0]
    values = np.array([r[5:10] for r in old('scores')]).reshape(-1,8,5)
    pay = np.take_along_axis(values,chosen[:,:,[1,2,0]],axis=2)
    gains = (pay[:,:,:1]-pay).reshape(-1,3)
    X = []
    for freq,_,panel in panels:
        histories = sum([r[5] for r in panel],[])
        labels = np.array([c[1] for c in histories])
        v = np.array([c[2] for c in histories])
        for i,(_,length,p,x,losses,_) in enumerate(panel):
            distances = np.abs(v-np.array(x)).sum(axis=1)
            self_rows = np.arange(i*4,i*4+4)
            same = labels==p
            near = np.argsort(distances,kind='stable')[:4]
            aligned = np.lexsort((np.arange(32),distances,~same))[:4]
            y = np.sort(losses)
            X.append([NAMES.index(freq),length,p,*x,y[1]-y[0],losses[0]-y[0],
                      same[self_rows].sum(),same[near].sum(),(near//4!=i).sum(),same.sum(),
                      distances[self_rows].sum(),distances[near].sum(),distances[aligned].sum()])
    assert len(X)==24576
    X = np.array(X)
    keep = np.arange(len(X))%(1024*8)<768*8
    train,ys = X[keep],gains[keep]
    tests = []
    for j,column in enumerate(train.T):
        cuts = np.quantile(column,np.arange(1,8)/8,method='inverted_cdf')
        tests.extend((j,int(k)) for k in np.unique(cuts))
    conditions = np.stack([train[:,j]<=v for j,v in tests]).astype(float)
    weights = np.column_stack([ys,np.ones(len(ys))])
    root = conditions @ weights
    totals = weights.sum(axis=0)
    joint = np.stack([(conditions*z) @ conditions.T for z in weights.T],axis=2)
    def optimize(counts,left):
        plain = counts[:3].max()
        right = counts-left
        values = left[:,:3].max(axis=1)+right[:,:3].max(axis=1)
        values[(left[:,3]<256)|(right[:,3]<256)] = -1
        k = np.argmax(values)
        if plain>=values[k]:
            return plain,ROUTES[np.argmax(counts[:3])]
        return values[k],(tests[k],ROUTES[np.argmax(left[k,:3])],ROUTES[np.argmax(right[k,:3])])
    maximum,structure = totals[:3].max(),ROUTES[np.argmax(totals[:3])]
    for i,condition in enumerate(tests):
        if min(root[i,3],totals[3]-root[i,3])<256:
            continue
        a,l = optimize(root[i],joint[i])
        b,r = optimize(totals-root[i],root-joint[i])
        if a+b>maximum:
            maximum,structure = a+b,(condition,l,r)
    assert maximum==model['fitMicros']
    def check(tree,mask):
        if 'column' in tree:
            j,t = tree['column'],tree['threshold']
            cond = X[:,j]<=t
            return ((j,t),check(tree['left'],mask & cond),check(tree['right'],mask & ~cond))
        original = tree['original']
        k = ROUTES.index(original)
        assert tree['size']==(mask & keep).sum() and tree['fitMicros']==gains[mask & keep,k].sum()
        member = mask[~keep]
        d = (gains[~keep,k]*member).reshape(-1,8).sum(axis=1)
        count = member.reshape(-1,8).any(axis=1).sum()
        assert tree['support']==count and int(tree['validationSum'])==d.sum()
        assert int(tree['validationSquared'])==sum(int(z)**2 for z in d)
        enabled = count>=32 and d.mean()>d.std(ddof=1)/np.sqrt(len(d))
        assert tree['route']==(original if enabled else 'P')
        return original
    assert check(model['tree'],np.ones(len(X),bool))==structure
    print('Matched full optimal tree, contributions and all four calibration decisions')


if __name__=='__main__':
    confirm()
