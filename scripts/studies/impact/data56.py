"""Public features and disjoint prior demand probes. No models or evaluation."""
from hashlib import sha256
import json
from pathlib import Path
import sys
from zipfile import ZipFile

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[2]/'.work'/'study56'
N,Q=48,64
FILES={
    'avila':('459/avila','6a7e552eb45f8766a4207a6407fcff98d25ac5482759f2ca84a871dd9f5ca202'),
    'gas':('224/gas+sensor+array+drift+dataset','91e8f466f202e7a093d657673ce47311c3e90416f7df3057966058961c351fe4')
}


def sha(data):
    return sha256(data).hexdigest()


def seal(name,content,flag):
    path=HERE/name
    if flag in sys.argv:
        with path.open('x',encoding='utf8',newline='\n') as f:
            json.dump(content,f,indent=2)
            f.write('\n')
    else:
        assert json.loads(path.read_bytes())==content


def read_source(name):
    from urllib.request import urlopen
    import numpy as np
    url,digest=FILES[name]
    path=ROOT/(name+'.zip')
    if '--fetch' in sys.argv and not path.exists():
        with urlopen('https://archive.ics.uci.edu/static/public/'+url+'.zip',timeout=120) as source:
            raw=source.read(20000000)
        assert sha(raw)==digest
        path.write_bytes(raw)
    assert sha(path.read_bytes())==digest
    x,y=[],[]
    with ZipFile(path) as z:
        files=(['avila/avila-tr.txt','avila/avila-ts.txt'] if name=='avila' else
               [f'Dataset/batch{i}.dat' for i in range(1,11)])
        for filename in files:
            boundary=len(x)
            for raw in z.read(filename).decode('ascii').splitlines():
                if name=='avila':
                    *values,lab=raw.split(',')
                else:
                    lab,*features=raw.split()
                    parts=[s.split(':') for s in features]
                    assert [int(k) for k,_ in parts]==list(range(1,129))
                    values=[v for _,v in parts]
                x.append(list(map(float,values)))
                y.append(lab.strip())
    return np.asarray(x),y,boundary


def prepare():
    import numpy as np
    ROOT.mkdir(exist_ok=True,parents=True)
    spec={}
    labels=bytearray()
    for name in FILES:
        x,y,boundary=read_source(name)
        assert np.isfinite(x).all()
        ordered=sorted(range(len(x)),key=lambda i:sha(f'aen56/{name}/{i}'.encode()))
        early=[i for i in ordered if i<boundary]
        late=[i for i in ordered if i>=boundary]
        scale=early[:1024]
        mu=x[scale].mean(axis=0)
        sd=x[scale].std(axis=0)
        features=np.clip(np.rint(512*(x-mu)/np.where(sd==0,1,sd)),-8192,8192).astype('<i2')
        seen={features[i].tobytes() for i in scale}
        def take(rows,n):
            chosen=[]
            for i in rows:
                key=features[i].tobytes()
                if key in seen:
                    continue
                seen.add(key)
                chosen.append(i)
                if len(chosen)==n:
                    break
            assert len(chosen)==n,(name,len(chosen),n)
            return chosen
        chosen=take(early[1024:],N*(120+Q))
        history,probes=chosen[:120*N],chosen[120*N:]
        evaluation=take(late,Q*N)
        vocab=sorted(set(y[:boundary]))
        assert set(y[boundary:])<=set(vocab)
        files={'x':features[history].tobytes(),'p':features[probes].tobytes(),
               'q':features[evaluation].tobytes(),'y':bytes(vocab.index(y[j]) for j in history)}
        labels.extend(vocab.index(y[j]) for j in evaluation)
        for k,b in files.items():
            (ROOT/(name+'.'+k)).write_bytes(b)
        spec[name]=dict(source=FILES[name],rows=len(x),boundary=boundary,cols=x.shape[1],
                        vocabulary=vocab,features=sha(files['x']),hashes={k:sha(b) for k,b in files.items()},
                        allocation=sha(json.dumps([scale,history,probes,evaluation]).encode()))
        print(name,x.shape,boundary,len(vocab),len(history),len(probes),len(evaluation))
    (ROOT/'targets.bin').write_bytes(labels)
    seal('inputs.json',dict(meta=spec,pools=N,queries=Q,truth=sha(labels)),'--record')


if __name__=='__main__':
    prepare()
