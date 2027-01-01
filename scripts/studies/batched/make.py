"""Freeze public Multiverse inputs without fitting. Never decode the test labels."""
from pathlib import Path
import json,sys,urllib.request
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'channels'))
from build import gram,np,scipy,sha,reports,pack,save

RECORDS={'AppliancesEnergy_disc':18497240,'AsphaltObstaclesCoordinates':18497270,'AtrialFibrillation':11206175,
         'AustraliaRainfall_disc':18497322,'AutomotiveRoadTrials':18497336,'BeijingPM10Quality_disc':18497561,
         'Blink':18735667,'BoneIntensitiesAgeGroup':18498586,'CharacterTrajectories':18723007,'Epilepsy':11206204,
         'EyesOpenShut':18496872,'Handwriting':11206227,'HouseholdPowerConsumption1_disc':18499150,
         'Libras':11206239,'StandWalkJump':11206278,'UIPRMD-DS-C':18511325}
FILES=['make.py','run.mjs','audit.py','../channels/build.py','../multiview/prepare.py','../progressive/replay.py',
       '../../../packages/client/src/progressive-review.ts','../../../packages/client/src/batch-review.ts',
       '../../../docs/study-84-plan.md']


def load(cache,name,pinned):
    sources=[]
    records=[[],[]]
    seen=set()
    removed=[0,0]
    dimensions=set()
    missing=[0,0]
    def sample(m):
        parts=m.split(b':')
        vals=[np.fromstring(part,sep=',') for part in parts]
        assert all(len(v)==part.count(b',')+1 for v,part in zip(vals,parts))
        arr=np.stack(vals)
        assert not np.isinf(arr).any()
        dimensions.add(len(vals))
        a=np.arange(arr.shape[1])
        grid=np.linspace(0,len(a)-1,64)
        if np.isfinite(arr).all():
            return np.array([np.interp(grid,a,row) for row in arr])
        output=[]
        for row in arr:
            ok=np.isfinite(row)
            missing[0]+=int((~ok).sum())
            missing[1]+=int(not ok.any())
            output.append(np.interp(grid,a[ok],row[ok]) if ok.any() else np.zeros(64))
        return np.array(output)
    for j,role in enumerate(('TRAIN','TEST')):
        fn=name+'_'+role+'.ts'
        path=cache/fn
        if not path.exists():
            url=f'https://zenodo.org/records/{RECORDS[name]}/files/{fn}?download=1'
            with urllib.request.urlopen(url,timeout=120) as r:
                b=r.read(60000001)
            assert pinned and sha(b)==pinned['sources'][j]['sha256']
            path.write_bytes(b)
        data=path.read_bytes()
        digest=sha(data)
        if pinned:
            assert digest==pinned['sources'][j]['sha256']
        raw=[r.strip() for r in data.splitlines() if r.strip() and r.strip()[:1] not in (b'#',b'@',b'%')]
        sources.append(dict(role=role,rows=len(raw),bytes=len(data),sha256=digest))
        for idx,r in enumerate(raw):
            split=r.rfind(b':')
            assert split>0
            x=sample(r[:split])
            key=sha(np.where(x==0,0.,x).astype('<f8').tobytes())
            if key in seen:
                removed[j]+=1
                continue
            seen.add(key)
            y=r[split+1:].strip() if j==0 else None
            rank=sha(f'AEN84/{name}/{role}/{idx}'.encode())
            records[j].append((rank,y,idx,x))
    assert len(dimensions)==1
    classes=sorted(set(t[1] for t in records[0]))
    assert None not in classes and 2<=len(classes)<=256
    fit,cal=[],[]
    for y in classes:
        group=sorted(t for t in records[0] if t[1]==y)[:1024//len(classes)]
        assert len(group)>=2,(name,len(group))
        hold=max(1,len(group)//4)
        cal+=group[:hold]
        fit+=group[hold:]
    parts=[sorted(fit),sorted(cal),sorted(records[1])[:512]]
    ids=[[r[2] for r in part] for part in parts]
    counts=list(map(len,parts))
    assert counts[0]>=7 and counts[-1]>0
    t=dict(name=name,record=RECORDS[name],classes=len(classes),channels=dimensions.pop(),removed=removed,missing=missing,
           counts=counts,dictionary=sha(b'\n'.join(classes)),split=sha(pack(ids).encode()),sources=sources)
    return t,parts,classes


def predict(t,parts,classes):
    train,cal,test=parts
    x=np.stack([r[3] for p in parts for r in p])
    y=np.eye(len(classes),dtype=np.int64)
    def truth(p):
        return y[[classes.index(r[1]) for r in p]]
    kernel=gram(x,len(train))
    predictions,temperatures=reports(kernel,truth(train),truth(cal))
    risk=((predictions[:len(cal)]-4096*truth(cal)[:,None,:])**2).sum(axis=(0,2)).tolist()
    return dict(name=t['name'],temps=temperatures,risk=risk,messages=predictions[len(cal):].tolist())


def main():
    cache=Path(sys.argv[1])
    flag=sys.argv[2]
    assert __debug__ and flag in ('--register','--fit','--check')
    cache.mkdir(exist_ok=True,parents=True)
    dest=HERE/'inputs.json'
    lock=None if flag=='--register' else json.loads(dest.read_bytes())
    files={f:sha((HERE/f).read_text(encoding='utf8').encode()) for f in FILES}
    versions=[sys.version.split()[0],np.__version__,scipy.__version__]
    if lock:
        assert lock['files']==files and lock['versions']==versions
    else:
        assert not dest.exists() and not (HERE/'panels').exists()
    tasks=[]
    for name in RECORDS:
        pin=lock['tasks'][len(tasks)] if lock else None
        t,parts,classes=load(cache,name,pin)
        print(name,t['counts'],t['removed'],flush=True)
        if pin:
            assert pin==t
            panel=pack(predict(t,parts,classes))+'\n'
            save(HERE/'panels'/(name+'.json'),panel,flag=='--fit')
        tasks.append(t)
    save(dest,json.dumps(dict(files=files,versions=versions,tasks=tasks),indent=2)+'\n',not lock)


if __name__=='__main__':
    main()
