"""Form two new disjoint panels. No model, routing, scoring or label balancing."""
from itertools import groupby
from io import BytesIO
from zipfile import ZipFile
from urllib.request import urlopen
import hashlib
import shutil
import sys
import numpy as np
from ledger57 import N,Q,WORK,sha,check

SOURCES={
    'wisdm':('507/wisdm+smartphone+and+smartwatch+activity+and+biometrics+dataset',
             '6e0147f181d8f5275918db65eeb9dc842a0185d37cb6b2f30cbf74ee6e205469'),
    'magic':('159/magic+gamma+telescope',
             '252e0a78333c108d0ea54537b61154aa781e95a15675e65ddf9b76993617191d')
}


def source(name):
    slug,digest=SOURCES[name]
    path=WORK/(name+'.zip')
    if '--fetch' in sys.argv and not path.exists():
        with urlopen('https://archive.ics.uci.edu/static/public/'+slug+'.zip',timeout=180) as r:
            with path.open('xb') as f:
                shutil.copyfileobj(r,f,262144)
    with path.open('rb') as f:
        assert hashlib.file_digest(f,'sha256').hexdigest()==digest
    return ZipFile(path)


def order(scope,j):
    return sha(f'aen57/{scope}/{j}'.encode())


def watch(raw):
    # Ignore the subject field. Neither timestamps nor activity codes are features.
    groups={}
    for label,rows in groupby(raw.splitlines(),key=lambda r:r.split(b',',2)[1]):
        seq=[r.rstrip(b';').split(b',')[2:] for r in rows]
        if len(seq)>len(groups.get(label,())):
            groups[label]=seq
    train,test=[],[]
    slot=0
    for label,seq in groups.items():
        t=[int(r[0]) for r in seq]
        if any(j<=i for i,j in zip(t,t[1:])):
            continue
        for j in range(min(16,len(seq)//200)):
            if 8<=j<=10:
                continue
            x=np.asarray([r[1:] for r in seq[j*200:(j+1)*200]],dtype='f8')
            assert x.shape==(200,3)
            a=np.column_stack((x,np.sqrt((x*x).sum(axis=1))))
            f=np.concatenate([a.mean(axis=0),a.std(axis=0),a.min(axis=0),a.max(axis=0),
                              np.abs(np.diff(a,axis=0)).mean(axis=0)])
            (train if j<8 else test).append((slot,f,label.decode('ascii')))
            slot+=1
    return train,test


def panels(name):
    with source(name) as archive:
        if name=='magic':
            data=archive.read('magic04.data').decode('ascii').splitlines()
            assert len(data)==19020
            rows=[]
            seen=set()
            for k in sorted(range(len(data)),key=lambda j:order('magic',j)):
                *x,label=data[k].split(',')
                f=np.asarray(x,dtype='f8')
                if f.tobytes() in seen:
                    continue
                seen.add(f.tobytes())
                rows.append((k,f,label))
            for i in range(N):
                h=i*(120+Q)
                yield rows[h:h+120],rows[h+120:h+120+Q]
        else:
            with ZipFile(BytesIO(archive.read('wisdm-dataset.zip'))) as inner:
                files=sorted(k for k in inner.namelist()
                             if k.startswith('wisdm-dataset/raw/watch/accel/') and k.endswith('.txt'))
                assert len(files)==51
                for i in sorted(range(len(files)),key=lambda j:order('watch',j))[:N]:
                    train,test=watch(inner.read(files[i]))
                    key=lambda v:order(f'watch/{i}',v[0])
                    yield sorted(train,key=key)[:120],sorted(test,key=key)[:Q]


def prepare():
    WORK.mkdir(parents=True,exist_ok=True)
    meta={}
    targets=bytearray()
    for name in SOURCES:
        vocab=list('ABCDEFGHIJKLMOPQRS') if name=='wisdm' else ['g','h']
        buf={k:bytearray() for k in 'xyq'}
        panels_seen=0
        for train,test in panels(name):
            panels_seen+=1
            assert len(train)==120 and len(test)==Q
            x=np.stack([r[1] for r in train+test])
            assert np.isfinite(x).all()
            mu,sd=x[:120].mean(axis=0),x[:120].std(axis=0)
            z=np.clip(np.rint(512*(x-mu)/np.where(sd==0,1,sd)),-8192,8192).astype('<i2')
            assert len(set(map(bytes,z)))==len(z)
            buf['x'].extend(z[:120].tobytes())
            buf['q'].extend(z[120:].tobytes())
            buf['y'].extend(vocab.index(r[2]) for r in train)
            targets.extend(vocab.index(r[2]) for r in test)
        assert panels_seen==N
        for k,b in buf.items():
            (WORK/(name+'.'+k)).write_bytes(b)
        meta[name]=dict(source=list(SOURCES[name]),cols=x.shape[1],vocabulary=vocab,
                        hashes={k:sha(b) for k,b in buf.items()})
        print(name,N,'pools',N*120,'train',N*Q,'test',x.shape[1],'features')
    (WORK/'targets.bin').write_bytes(targets)
    check('inputs.json',dict(meta=meta,pools=N,queries=Q,truth=sha(targets)),'--record')


if __name__=='__main__':
    prepare()
