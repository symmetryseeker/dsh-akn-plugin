"""Prepare the frozen dataset panel without running any classifiers."""
from hashlib import sha256
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]/'.work'/'study54'
NAMES = """ChlorineConcentration Computers CricketX EOGHorizontalSignal EthanolLevel FaceAll Fish FordA FreezerRegularTrain Haptics InsectWingbeatSound LargeKitchenAppliances MedicalImages MixedShapesRegularTrain OSULeaf Phoneme PowerCons SemgHandGenderCh2 SmoothSubspace Strawberry SwedishLeaf SyntheticControl TwoPatterns UWaveGestureLibraryX""".split()


def hashof(b):
    return sha256(b).hexdigest()


def seal(name,obj,flag):
    path = HERE/name
    if flag in sys.argv:
        with path.open('x',encoding='utf8',newline='\n') as f:
            json.dump(obj,f,indent=2)
            f.write('\n')
    else:
        assert json.loads(path.read_bytes())==obj


def prepare():
    import numpy as np
    sys.path.insert(0,str(HERE.parent/'signals'))
    import fetch
    fetch.ROOT=ROOT
    ROOT.mkdir(exist_ok=True,parents=True)
    def parse(raw):
        dataset=fetch.parse(raw)
        x=np.asarray([record for record,_ in dataset],dtype=np.float64)
        v=x-x.mean(axis=1,keepdims=True)
        v[np.ptp(x,axis=1)==0]=0
        s=np.sqrt((v*v).mean(axis=1,keepdims=True))
        norm=np.rint(128*v/np.where(s==0,1,s))
        assert np.max(np.abs(norm))<32768
        return [(row.tobytes(),y) for row,(_,y) in zip(norm.astype('<i2'),dataset)]
    refs={}
    targets=bytearray()
    for name in NAMES:
        files=[ROOT/(name+'_'+s+'.ts') for s in ('TRAIN','TEST')]
        if not all(f.exists() for f in files):
            assert '--fetch' in sys.argv
            fetch.get(name)
        src=[f.read_bytes() for f in files]
        train,test=map(parse,src)
        queries,eligible={},{}
        for x,y in test:
            queries.setdefault(x,y)
        for j,(x,y) in enumerate(train):
            if x not in queries:
                eligible.setdefault(x,(j,y))
        ref=dict(url=fetch.BASE+name+'.zip',hashes=list(map(hashof,src)),length=len(train[0][0])//2,
                 train=len(train),test=len(test),eligible=len(eligible),unique=len(queries))
        refs[name]=ref
        if len(eligible)<120:
            print('Insufficient history',name,len(eligible))
            continue
        vocab=sorted(set(y for x,y in train))
        assert set(queries.values())<=set(vocab)
        selected=sorted(eligible,key=lambda x:hashof(f'aen54/{name}/{eligible[x][0]}'.encode()))[:120]
        ref.update(labels=vocab,ids=[eligible[x][0] for x in selected])
        payload=b''.join(selected)+b''.join(queries)
        labels=bytes(vocab.index(eligible[x][1]) for x in selected)
        ref.update(features=hashof(payload),classes=hashof(labels))
        (ROOT/(name+'.bin')).write_bytes(payload)
        (ROOT/(name+'.y')).write_bytes(labels)
        targets.extend(vocab.index(y) for y in queries.values())
    (ROOT/'targets.bin').write_bytes(targets)
    spec=dict(sources=refs,truth=hashof(targets),size=len(targets))
    seal('inputs.json',spec,'--record')
    print('Eligible',sum('ids' in v for v in refs.values()),'tests',len(targets))


if __name__=='__main__':
    prepare()
