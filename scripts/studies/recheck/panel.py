"""Labels are not used in the split. Keep test targets outside the prediction process."""
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile
import io
import json
import sys

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[2]/'.work'/'study55'
FILES={
 'bean':('602/dry+bean+dataset','0a64eff5be87f48c3dbbfc0a12a56c5d5b5167ef8e61cd45d69b3e7c7130c06f'),
 'drive':('325/dataset+for+sensorless+drive+diagnosis','fbce04b326362156f007838cec6b12ab462113a467e7cc529f43471065460c77'),
 'shuttle':('148/statlog+shuttle','a03e1f23755093eff5b8d9656f944ae3240a376065cf4360d090f5fe0aff9bef')
}
N=64
Q=64


def sha(b):
    return sha256(b).hexdigest()


def seal(name,obj,flag):
    path=HERE/name
    if flag in sys.argv:
        with path.open('x',encoding='utf8',newline='\n') as f:
            json.dump(obj,f,indent=2)
            f.write('\n')
    else:
        assert json.loads(path.read_bytes())==obj


def source(name):
    import numpy as np
    from urllib.request import urlopen
    import shutil
    import subprocess
    path=ROOT/(name+'.zip')
    uri,expected=FILES[name]
    if not path.exists() and '--fetch' in sys.argv:
        with urlopen('https://archive.ics.uci.edu/static/public/'+uri+'.zip',timeout=100) as r:
            b=r.read(50000000)
        assert sha(b)==expected
        path.write_bytes(b)
    assert sha(path.read_bytes())==expected
    with ZipFile(path) as z:
        if name=='bean':
            text=z.read('DryBeanDataset/Dry_Bean_Dataset.arff').decode().split('@DATA')[1]
            rows=[s.strip().rsplit(',',1) for s in text.splitlines() if s.strip()]
            x=np.array([a.split(',') for a,b in rows],dtype=np.float64)
            return x,[b for a,b in rows],None
        boundary=None
        if name=='drive':
            data=np.loadtxt(io.BytesIO(z.read('Sensorless_drive_diagnosis.txt')))
        else:
            file=ROOT/'shuttle.trn.Z'
            file.write_bytes(z.read(file.name))
            cmd=['7z','e','-so'] if shutil.which('7z') else ['gzip','-dc']
            train=np.loadtxt(io.BytesIO(subprocess.check_output([*cmd,str(file)])))
            test=np.loadtxt(io.BytesIO(z.read('shuttle.tst')))
            boundary=len(train)
            assert (boundary,len(test))==(43500,14500)
            data=np.vstack([train,test])
        return data[:,:-1],[str(int(v)) for v in data[:,-1]],boundary


def prepare():
    import numpy as np
    ROOT.mkdir(exist_ok=True,parents=True)
    meta={}
    truth=bytearray()
    for name in FILES:
        x,y,boundary=source(name)
        assert np.isfinite(x).all()
        seq=sorted(range(len(x)),key=lambda i:sha(f'aen55/{name}/{i}'.encode()))
        train=[j for j in seq if boundary is None or j<boundary]
        test=[j for j in seq if boundary is not None and j>=boundary]
        ref=train[:1024]
        mu=x[ref].mean(axis=0)
        sd=x[ref].std(axis=0)
        v=np.clip(np.rint(512*(x-mu)/np.where(sd==0,1,sd)),-8192,8192).astype('<i2')
        seen={v[j].tobytes() for j in ref}
        def take(order,count):
            keep=[]
            for j in order:
                token=v[j].tobytes()
                if token not in seen:
                    seen.add(token)
                    keep.append(j)
                    if len(keep)==count:
                        break
            assert len(keep)==count
            return keep
        history=take(train[1024:],N*120)
        evaluation=take(test if boundary else train[1024:],N*Q)
        vocab=sorted(set(y))
        features=v[history+evaluation].tobytes()
        labels=bytes(vocab.index(y[j]) for j in history)
        truth.extend(vocab.index(y[j]) for j in evaluation)
        (ROOT/(name+'.bin')).write_bytes(features)
        (ROOT/(name+'.y')).write_bytes(labels)
        meta[name]=dict(source=FILES[name],rows=len(x),cols=x.shape[1],vocabulary=vocab,boundary=boundary,
                        reference=sha(json.dumps(ref).encode()),indices=sha(json.dumps(history+evaluation).encode()),
                        features=sha(features),labels=sha(labels))
        print(name,x.shape,len(vocab),len(history),len(evaluation))
    (ROOT/'targets.bin').write_bytes(truth)
    seal('inputs.json',dict(meta=meta,truth=sha(truth),pools=N,queries=Q),'--record')


if __name__=='__main__':
    prepare()
