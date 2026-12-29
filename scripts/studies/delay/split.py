"""ISOLET public roles, reconstructed recording blocks and fixed permutations."""
from hashlib import sha256
from pathlib import Path
import shutil
import subprocess
import sys
import io
import json

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]/'.work'/'study53'
URL = 'https://archive.ics.uci.edu/static/public/54/isolet.zip'
FILES = {
 'isolet1+2+3+4.data.Z':'fb0212ddc4202cb39292bb8e780cd9d25827bc77ceb2c7f31ff20f692358235e',
 'isolet5.data.Z':'855ceb28edd717a321a9d91ad653e03670d5fb4bb98a551452f0f01c4b0d41c2'
}


def sha(raw):
    return sha256(raw).hexdigest()


def seal(name, data, flag):
    path = HERE/name
    if flag in sys.argv:
        with path.open('x',encoding='utf8',newline='\n') as out:
            json.dump(data,out,indent=2)
            out.write('\n')
    else:
        assert json.loads(path.read_bytes()) == data


def extract():
    from urllib.request import urlopen
    from zipfile import ZipFile
    ROOT.mkdir(exist_ok=True,parents=True)
    if '--fetch' in sys.argv and not all((ROOT/k).exists() for k in FILES):
        with urlopen(URL,timeout=120) as response:
            archive = ZipFile(io.BytesIO(response.read(15000000)))
        for k,expected in FILES.items():
            b = archive.read(k)
            assert sha(b)==expected
            (ROOT/k).write_bytes(b)
    for k,expected in FILES.items():
        path = ROOT/k
        assert sha(path.read_bytes())==expected
        args = ['7z','e','-so'] if shutil.which('7z') else ['gzip','-dc']
        yield subprocess.check_output([*args,str(path)])


def order(role, rows):
    return sorted(rows,key=lambda j:sha(f'aen53/{role}/{j}'.encode()))


def runs(y, start):
    boundaries = [start]+[i for i in range(start+1,len(y)) if y[i]<y[i-1]]+[len(y)]
    return [list(range(a,b)) for a,b in zip(boundaries,boundaries[1:])]


def split():
    import numpy as np
    train,test = [np.loadtxt(io.BytesIO(raw),delimiter=',') for raw in extract()]
    assert train.shape==(6238,618) and test.shape==(1559,618)
    features = np.vstack([train[:,:-1],test[:,:-1]])
    assert np.max(np.abs(features))<=1
    vectors = np.rint(features*10000).astype('<i2')
    assert len(set(row.tobytes() for row in vectors))==7797
    assert np.allclose(features, vectors.astype(float)/10000, rtol=0, atol=1e-10)
    y,t = [data[:,-1].astype('u1') for data in (train,test)]
    early = runs(y[:3120],0)
    late = runs(y,3120)
    future = runs(t,0)
    assert len(early)==60 and len(late)==120 and len(future)==30
    assert all(len(r)==52 for r in early) and all(len(r)>=51 for r in future)
    assert all(len(r)>=25 for r in late)
    history,queries = [],[]
    for p in range(30):
        for group in range(4):
            if group<2:
                block = early[group*30+p]
                seed,extra = block[1::2],block[::2]
            else:
                i = (group-2)*60+2*p
                seed,extra = late[i+1],late[i]
            assert sorted(map(int,y[seed]))==list(range(1,27))
            history.extend(order('seed',seed)+order('extra',extra)[:24])
        queries.extend(order('query',future[p]))
    assert len(set(history))==6000 and len(set(queries))==1559
    meta = dict(files=FILES, counts=list(map(len,future)), trainRuns=list(map(len,late)))
    for name,array in [('history',vectors[history]),('classes',y[history]),
                       ('query',vectors[len(train)+np.array(queries)]),('target',t[queries])]:
        b = array.tobytes()
        meta[name] = sha(b)
        (ROOT/(name+'.bin')).write_bytes(b)
    seal('inputs.json',meta,'--record')
    print(meta['target'],len(history),len(queries))


if __name__=='__main__':
    split()
