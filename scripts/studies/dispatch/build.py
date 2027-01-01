from pathlib import Path
import json,sys,zipfile,urllib.request,io
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'batched'))
from make import np,scipy,gram,reports,sha,save,pack
BASE='https://www.timeseriesclassification.com/aeon-toolkit/'
NAMES=["Adiac","ArrowHead","CBF","CinCECGTorso","Crop","ECG5000","HandOutlines","InlineSkate","Mallat","MoteStrain","NonInvasiveFetalECGThorax1","ShapesAll","StarLightCurves","Symbols","ToeSegmentation1","PLAID","GestureMidAirD1"]


def load(cache,name,pin):
    files=[name+'_'+role+'.ts' for role in ('TRAIN','TEST')]
    if any(not (cache/f).exists() for f in files):
        with urllib.request.urlopen(BASE+name+'.zip',timeout=180) as response:
            data=response.read(115000001)
        assert len(data)<=115000000 and pin
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            for f,digest in zip(files,pin['sources'],strict=True):
                assert z.getinfo(f).file_size<=155000000
                raw=z.read(f)
                assert sha(raw)==digest
                if not (cache/f).exists():
                    (cache/f).write_bytes(raw)
    seen=set()
    sources,counts,records=[],[],[]
    for side,f in enumerate(files):
        raw=(cache/f).read_bytes()
        sources.append(sha(raw))
        if pin:
            assert sources[-1]==pin['sources'][side]
        batch=[]
        i=0
        for row in raw.splitlines():
            if not row.strip() or row.strip()[:1] in (b'@',b'%',b'#'):
                continue
            stop=row.rfind(b':')
            assert stop>0 and row.count(b':')==1
            vec=np.fromstring(row[:stop],sep=',')
            assert len(vec)==row[:stop].count(b',')+1 and np.isfinite(vec).all()
            x=np.interp(np.linspace(0,len(vec)-1,64),np.arange(len(vec)),vec)
            stamp=sha(np.where(x==0,0.,x).astype('<f8').tobytes())
            if stamp not in seen:
                seen.add(stamp)
                batch.append((sha(f'AEN85/{name}/{side}/{i}'.encode()),i,
                              row[stop+1:].strip() if not side else None,x))
            i+=1
        counts.append([i,i-len(batch)])
        records.append(sorted(batch))
    classes=sorted(set(t[2] for t in records[0]))
    learn,cal=[],[]
    for label in classes:
        g=[r for r in records[0] if r[2]==label][:1024//len(classes)]
        assert len(g)>=2,(name,label)
        k=max(1,len(g)//4)
        learn.extend(g[k:])
        cal.extend(g[:k])
    groups=[sorted(learn),sorted(cal),records[1][:341]]
    assert len(learn)>=7 and len(groups[-1])>=128
    t=dict(name=name,sources=sources,counts=counts,classes=len(classes),
           sizes=list(map(len,groups)),dictionary=sha(b'\n'.join(classes)),
           split=sha(pack([[a[1] for a in g] for g in groups]).encode()))
    return t,groups,classes


FILES=['build.py','run.mjs','audit.py','../multiview/prepare.py','../channels/build.py','../batched/make.py',
       '../batched/audit.py','../progressive/replay.py','../../../packages/client/src/batch-review.ts',
       '../../../packages/client/src/transport-selection.ts','../../../packages/client/src/progressive-review.ts',
       '../../../docs/study-85-plan.md']


def predict(t,groups,classes):
    learn,cal,test=groups
    x=np.stack([row[-1] for part in groups for row in part])[:,None,:]
    values=np.eye(len(classes),dtype=np.int64)
    def truth(records):
        return values[[classes.index(r[2]) for r in records]]
    posts,temps=reports(gram(x,len(learn)),truth(learn),truth(cal))
    risk=((posts[:len(cal)]-4096*truth(cal)[:,None,:])**2).sum(axis=(0,2))
    return dict(name=t['name'],risk=risk.tolist(),temperatures=temps,
                calibration=posts[:len(cal)].tolist(),messages=posts[len(cal):].tolist())


def main():
    cache=Path(sys.argv[1])
    cache.mkdir(exist_ok=True,parents=True)
    flag=sys.argv[2]
    assert __debug__ and flag in ('--register','--fit','--check')
    path=HERE/'inputs.json'
    pins=None if flag=='--register' else json.loads(path.read_bytes())
    files={f:sha((HERE/f).read_text(encoding='utf8').encode()) for f in FILES}
    versions=[sys.version.split()[0],np.__version__,scipy.__version__]
    if pins:
        assert pins['versions']==versions and pins['files']==files
    else:
        assert not path.exists() and not (HERE/'panels').exists()
    tasks=[]
    for name in NAMES:
        pin=pins['tasks'][len(tasks)] if pins else None
        t,parts,classes=load(cache,name,pin)
        tasks.append(t)
        print(name,t['sizes'],flush=True)
        if pin:
            assert pin==t
            data=predict(t,parts,classes)
            save(HERE/'panels'/(name+'.json'),pack(data)+'\n',flag=='--fit')
    assert len(tasks)==17 and sum(t['sizes'][2] for t in tasks)==5290
    save(path,json.dumps(dict(files=files,versions=versions,tasks=tasks),indent=2)+'\n',not pins)


if __name__=='__main__':
    main()
