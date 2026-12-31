"""OpenML-CC18 outer fold zero. Only --write and --check fit classifiers."""
import os
for var in ('OMP_NUM_THREADS','OPENBLAS_NUM_THREADS','MKL_NUM_THREADS','NUMEXPR_NUM_THREADS'):
    os.environ[var]='1'

from hashlib import sha256
from pathlib import Path
import json
import sys
from urllib.request import urlopen

import numpy as np
import pandas as pd
import pyarrow
import scipy
import sklearn
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import ExtraTreesClassifier
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import OneHotEncoder,StandardScaler
from sklearn.naive_bayes import GaussianNB
from sklearn.svm import SVC
from sklearn.metrics.pairwise import euclidean_distances

HERE=Path(__file__).resolve().parent
TASKS=[(14, 14, 'mfeat-fourier', 'class'),
       (50, 49, 'tic-tac-toe', 'Class'),
       (151, 219, 'electricity', 'class'),
       (188, 2079, 'eucalyptus', 'Utility'),
       (307, 3022, 'vowel', 'Class'),
       (458, 3549, 'analcatdata_authorship', 'Author'),
       (1049, 3902, 'pc4', 'c'),
       (1489, 9952, 'phoneme', 'Class'),
       (1501, 9964, 'semeion', 'Class'),
       (1485, 9976, 'madelon', 'Class'),
       (1486, 9977, 'nomao', 'Class'),
       (1487, 9978, 'ozone-level-8hr', 'Class'),
       (1468, 9981, 'cnae-9', 'Class'),
       (1475, 9985, 'first-order-theorem-proving', 'Class'),
       (6332, 14954, 'cylinder-bands', 'band_type'),
       (4538, 14969, 'GesturePhaseSegmentationProcessed', 'Phase'),
       (1478, 14970, 'har', 'Class'),
       (23381, 125920, 'dresses-sales', 'Class'),
       (40499, 125922, 'texture', 'Class'),
       (40668, 146195, 'connect-4', 'class'),
       (40983, 146820, 'wilt', 'class'),
       (41027, 167119, 'jungle_chess_2pcs_raw_endgame_complete', 'class'),
       (40978, 167125, 'Internet-Advertisements', 'class')]
FILES=['prepare.py','run.mjs','audit.py','../../../docs/study-80-plan.md',
       '../../../packages/client/src/protected-review.ts']
MODELS=['1NN','GaussianNB','Logistic','ExtraTrees','RBF-SVC']


def sha(data):
    return sha256(data).hexdigest()


def pack(x):
    return json.dumps(x,separators=(',',':'))


def partition(cache,entry,pins,lock):
    did,tid,name,target=entry
    def fetch(file,url):
        path=cache/file
        if not path.exists():
            with urlopen(url,timeout=180) as r:
                data=r.read()
            assert sha(data)==lock['archives'][url]
            path.write_bytes(data)
        pins[url]=sha(path.read_bytes())
        if lock:
            assert pins[url]==lock['archives'][url]
        return path
    pq=fetch(f'{did}.pq',f'https://data.openml.org/datasets/{did//10000:04d}/{did:04d}/dataset_{did}.pq')
    arff=fetch(f'{did}.split',f'https://openml.org/api_splits/get/{tid}/Task_{tid}_splits.arff')
    lines=arff.read_text(encoding='utf8').splitlines()
    assert name.lower() in lines[0].lower()
    index=lines.index('@data')
    tab=pd.read_parquet(pq,engine='pyarrow')
    dropped={6332:['timestamp','cylinder_number'],307:['Speaker_Number']}.get(did,[])
    x=tab.drop(columns=[target,*dropped])
    folds={}
    for line in lines[index+1:]:
        if not line.strip():
            continue
        role,r,rep,k=line.split(',')
        if rep=='0' and k=='0':
            assert role in ('TRAIN','TEST') and int(r) not in folds
            folds[int(r)]=role
    assert set(folds)==set(range(len(x)))
    # Exact feature collisions stay on the test side. First original row wins.
    order=sorted(folds,key=lambda j:(folds[j]!='TEST',j))
    unique=x.iloc[order].duplicated(keep='first').to_numpy()
    usable=[j for j,dup in zip(order,unique) if not dup]
    test=[j for j in usable if folds[j]=='TEST']
    train=sorted((j for j in usable if folds[j]=='TRAIN'),key=lambda j:sha(f'AEN80/{did}/{j}'.encode()))
    k=min(len(train)//5,512)
    learn,select,admit=train[:3*k],train[3*k:4*k],train[4*k:5*k]
    assert k>=50 and len(test)>=20
    info=dict(id=did,task=tid,name=name,raw=len(x),duplicates=int(unique.sum()),features=x.shape[1],
              learn=len(learn),select=k,admit=k,test=len(test),unused=len(train)-5*k,
              layout=sha(pack([learn,select,admit,test]).encode()))
    return info,x,tab[target],[learn,select,admit,test]


def train(entry,x,target,parts):
    learn,select,admit,test=parts
    rest=select+admit+test
    assert not target.isna().any()
    y=pd.factorize(target.astype(str),sort=True)[0].astype(int)
    assert y.max()<32
    numeric=list(x.select_dtypes(include='number').columns)
    categoric=[c for c in x if c not in numeric]
    for c in categoric:
        x[c]=x[c].astype('string').fillna('<missing>').astype(str)
    enc=ColumnTransformer([
        ('n',make_pipeline(SimpleImputer(strategy='median'),StandardScaler()),numeric),
        ('c',OneHotEncoder(handle_unknown='ignore',sparse_output=False),categoric)
    ])
    a=enc.fit_transform(x.iloc[learn])
    query=enc.transform(x.iloc[rest])
    assert np.isfinite(a).all() and np.isfinite(query).all()
    labels=y[learn]
    bins=np.arange(len(learn))%5
    dist=euclidean_distances(query,a,squared=True).round(8)
    ranks=np.argsort(dist,axis=1,kind='stable')
    near=labels[ranks[:,:15]]
    def vote(seq):
        return max(dict.fromkeys(seq),key=seq.count)
    five=[vote(v) for v in near[:,:5].tolist()]
    fifteen=[vote(v) for v in near.tolist()]
    fields=[near[:,0],five,fifteen,(near[:,:5]==np.array(five)[:,None]).sum(axis=1)]
    for t in range(4):
        keep=bins!=t if t<3 else np.ones(len(a),dtype=bool)
        # Variants 0,1,2 each withhold one fifth. Variant 3 is pooled.
        assert len(set(labels[keep]))>=2
        first=np.argmax(keep[ranks],axis=1)
        fields.append(labels[ranks[np.arange(len(rest)),first]])
        for model in (GaussianNB(var_smoothing=1e-7),
                      LogisticRegression(C=1.0,solver='lbfgs',max_iter=2000),
                      ExtraTreesClassifier(n_estimators=96,n_jobs=1,random_state=8000+t),
                      SVC(kernel='rbf',C=3,gamma='scale')):
            model.fit(a[keep],labels[keep])
            fields.append(model.predict(query))
    fields.append(y[rest])
    matrix=np.column_stack(fields).astype(int)
    assert matrix.shape==(len(rest),25)
    k=len(select)
    return [matrix[:k].tolist(),matrix[k:2*k].tolist(),matrix[2*k:].tolist()]


def main():
    cache=Path(sys.argv[1])
    cache.mkdir(exist_ok=True,parents=True)
    mode=sys.argv[2]
    assert __debug__ and mode in ('--freeze','--write','--check')
    manifest=HERE/'inputs.json'
    lock=None if mode=='--freeze' else json.loads(manifest.read_bytes())
    versions=[sys.version.split()[0],np.__version__,pd.__version__,pyarrow.__version__,
              scipy.__version__,sklearn.__version__]
    files={p:sha((HERE/p).read_text(encoding='utf8').encode()) for p in FILES}
    if lock:
        assert lock['files']==files and lock['versions']==versions
    pins,layout={},[]
    for entry in TASKS:
        info,x,target,parts=partition(cache,entry,pins,lock)
        layout.append(info)
        panel=HERE/'panels'/f"{entry[0]}.json"
        if lock is None:
            assert not panel.exists()
            continue
        assert info==lock['tasks'][len(layout)-1]
        rows=train(entry,x,target,parts)
        payload=pack(rows)+'\n'
        if mode=='--write':
            panel.parent.mkdir(exist_ok=True)
            if not panel.exists():
                with panel.open('x',encoding='utf8',newline='\n') as f:
                    f.write(payload)
        assert panel.read_text(encoding='utf8')==payload
        print(info['name'],len(rows[-1]),flush=True)
    meta=dict(versions=versions,models=MODELS,archives=pins,tasks=layout,files=files)
    assert len(layout)==23 and sum(r['test'] for r in layout)==25219
    if lock is None:
        with manifest.open('x',encoding='utf8',newline='\n') as f:
            f.write(json.dumps(meta,indent=2)+'\n')
    else:
        assert meta==lock
    print('Verified OpenML archive and partition hashes',flush=True)


if __name__=='__main__':
    main()
