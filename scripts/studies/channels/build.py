"""Freeze structural metadata only, fit after registration, then release targets separately."""
import hashlib,json,sys,urllib.request,zipfile
from pathlib import Path

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'multiview'))
from prepare import np,scipy,sha,reports,pack

NAMES=["ArticularyWordRecognition","BasicMotions","ERing","FingerMovements","HandMovementDirection","Heartbeat","JapaneseVowels","LSST","NATOPS","RacketSports","SelfRegulationSCP1","SelfRegulationSCP2","SpokenArabicDigits"]
BASE="https://www.timeseriesclassification.com/aeon-toolkit/"
FILES=['build.py','run.mjs','audit.py','../multiview/prepare.py','../../../docs/study-82-plan.md',
       '../../../packages/client/src/view-review.ts','../../../packages/client/src/admitted-review.ts']


def load(cache,name,release):
    path=cache/(name+'.zip')
    if not path.exists():
        with urllib.request.urlopen(BASE+path.name,timeout=150) as stream:
            data=stream.read(155000000)
            assert len(data)<155000000
            path.write_bytes(data)
    features,labels,targets,pins=[],[],[],[]
    with zipfile.ZipFile(path) as z:
        for suffix in ('TRAIN','TEST'):
            body=z.read(name+'_'+suffix+'.ts')
            pins.append(sha(body))
            for line in body.splitlines():
                if not line.strip() or line.strip().startswith((b'@',b'#',b'%')):
                    continue
                parts=line.strip().split(b':')
                seq=[np.fromstring(a,sep=',') for a in parts[:-1]]
                assert all(len(x)==a.count(b',')+1 for x,a in zip(seq,parts))
                x=np.stack(seq)
                assert x.shape[1]>0 and np.isfinite(x).all()
                indices=np.arange(x.shape[1])
                grid=np.linspace(0,x.shape[1]-1,64)
                features.append(np.array([np.interp(grid,indices,row) for row in x]))
                if suffix=='TRAIN':
                    labels.append(parts[-1].strip())
                elif release:
                    targets.append(parts[-1].strip())
    classes=sorted(set(labels))
    return (pins,np.stack(features),np.array([classes.index(y) for y in labels]),
            [classes.index(y) for y in targets],sha(b'\n'.join(classes)))


def split(name,x,y):
    def rank(i):
        return sha(f'AEN82/{name}/{i}'.encode())
    seen=set()
    train,test=[],[]
    for i,row in enumerate(x):
        key=sha(np.where(row==0,0.,row).astype('<f8').tobytes())
        if key not in seen:
            (train if i<len(y) else test).append(i)
            seen.add(key)
    ordered=sorted(train,key=rank)
    h=min(512,len(train)//5)
    admit=ordered[:h]
    k=int(y.max())+1
    learn,cal=[],[]
    for j in range(k):
        ids=[i for i in ordered[h:] if y[i]==j][:1536//k]
        assert len(ids)>=2,(name,j,len(ids))
        v=max(1,len(ids)//4)
        cal.extend(ids[:v])
        learn.extend(ids[v:])
    assert min(len(learn),len(test))>=7 and len(admit)>0
    return [sorted(p,key=rank) for p in [learn,cal,admit,test]],len(x)-len(seen)


def gram(raw,n):
    # A common, data-independent bank of short filters and time-domain features.
    mu=raw.mean(axis=2,keepdims=True)
    sd=raw.std(axis=2,keepdims=True)
    z=(raw-mu)/np.maximum(sd,1e-10)
    blocks=[]
    def add(x):
        x=x.reshape(len(x),-1)
        blocks.append(x/np.maximum(np.linalg.norm(x,axis=1,keepdims=True),1e-10))
    add(z)
    add(np.diff(z,axis=2))
    add(np.abs(np.fft.rfft(z,axis=2))[:,:,1:])
    levels=np.concatenate([mu,sd],axis=2)
    add(np.clip((levels-levels[:n].mean(axis=0))/np.maximum(levels[:n].std(axis=0),1e-10),-6,6))
    features=[]
    for d in (1,2,4,8):
        for t in [(1,-2,1),(-1,0,1),(1,1,1)]:
            a,b,c=t
            values=a*z[:,:,:-2*d]+b*z[:,:,d:-d]+c*z[:,:,2*d:]
            features.extend([values.max(axis=2),values.min(axis=2),4*((values>0).mean(axis=2)-.5)])
    add(np.concatenate(features,axis=1))
    f=np.concatenate(blocks+[np.ones((len(z),1))*.01],axis=1)
    f/=np.linalg.norm(f,axis=1,keepdims=True)
    return (f@f[:n].T).round(10)


def fit(t,x,parts,y):
    learn,cal,adm,test=parts
    order=learn+cal+adm+test
    labels=np.eye(t['classes'],dtype=np.int64)
    models,temps=[],[]
    def add(g):
        messages,scales=reports(g,labels[y[learn]],labels[y[cal]])
        models.append(messages)
        temps.append(scales)
    kernels=[]
    for group in t['groups']:
        kernel=gram(x[np.ix_(order,group)],len(learn))
        kernels.append(kernel)
        add(kernel)
    add(np.mean(kernels,axis=0).round(10))
    return dict(name=t['name'],views=len(kernels),size=len(labels),temperatures=temps,
                calibration=y[cal].tolist(),admission=y[adm].tolist(),
                messages=np.stack(models,axis=1).tolist())


def save(path,blob,create):
    if create and not path.exists():
        path.parent.mkdir(exist_ok=True,parents=True)
        with path.open('x',encoding='utf8',newline='\n') as f:
            f.write(blob)
    assert path.read_text(encoding='utf8')==blob,path


def main():
    cache=Path(sys.argv[1])
    mode=sys.argv[2]
    assert __debug__ and mode in ('--freeze','--blind','--release','--check')
    cache.mkdir(parents=True,exist_ok=True)
    dest=HERE/'inputs.json'
    lock=None if mode=='--freeze' else json.loads(dest.read_bytes())
    files={f:sha((HERE/f).read_text(encoding='utf8').encode()) for f in FILES}
    versions=[sys.version.split()[0],np.__version__,scipy.__version__]
    if lock:
        assert files==lock['files'] and versions==lock['versions']
    else:
        assert not (HERE/'panels').exists() and not (HERE/'targets.json').exists()
    release=mode in ('--release','--check')
    if release:
        assert (HERE/'blind.json').exists() and (HERE/'bounds.json').exists()
    datasets,targets=[],{}
    for name in NAMES:
        pins,x,y,answers,classes=load(cache,name,release)
        parts,deleted=split(name,x,y)
        groups=[v.tolist() for v in np.array_split(np.arange(x.shape[1]),min(6,x.shape[1]))]
        t=dict(name=name,family='SCP' if name.startswith('SelfRegulationSCP') else name,
               pins=pins,classes=len(set(y)),dictionary=classes,groups=groups,removed=deleted,
               original=[len(y),len(x)-len(y)],counts=list(map(len,parts)),split=sha(pack(parts).encode()))
        datasets.append(t)
        print(name,t['counts'],deleted,flush=True)
        if lock:
            assert lock['datasets'][len(datasets)-1]==t
        if mode in ('--blind','--check'):
            blob=pack(fit(t,x,parts,y))+'\n'
            save(HERE/'panels'/(name+'.json'),blob,mode=='--blind')
        if release:
            targets[name]=[answers[i-len(y)] for i in parts[-1]]
    data=dict(files=files,versions=versions,datasets=datasets)
    save(dest,json.dumps(data,indent=2)+'\n',not lock)
    if release:
        save(HERE/'targets.json',pack(targets)+'\n',mode=='--release')


if __name__=='__main__':
    main()
