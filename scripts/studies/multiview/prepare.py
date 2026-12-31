"""Replay fixed public feature files. No test reference enters fit or blind replay."""
import os
for var in ('OMP_NUM_THREADS','OPENBLAS_NUM_THREADS','MKL_NUM_THREADS','NUMEXPR_NUM_THREADS'):
    os.environ[var]='1'

import sys
from pathlib import Path
import hashlib,urllib.request,json
NAMES=['100Leaves','3Sources','BBC4view','Caltech101-7','MSRC-v5','NUS-WIDE','OutdoorScene','Reuters-1500']
COMMIT='03ead31e6538322e4e0701c3c28a01595c1a015d'
BASE='https://raw.githubusercontent.com/ChuanbinZhang/Multi-view-datasets/'+COMMIT+'/'

import io,struct,zlib,numpy as np,scipy,scipy.io,scipy.sparse as sp
def sha(b):
    return hashlib.sha256(b).hexdigest()
def decode(b):
    assert b.startswith(b'MATLAB 5.0') and b[126:128]==b'IM'
    pos=128
    for _ in range(2):
        kind,size=struct.unpack_from('<II',b,pos)
        assert kind==15
        frame=zlib.decompress(b[pos+8:pos+8+size])
        typ,length=struct.unpack_from('<II',frame)
        assert typ==14 and len(frame)==length+8
        pos+=8+size
    obj=scipy.io.loadmat(io.BytesIO(b[:pos]),variable_names=['X','y'])
    y=obj['y'].ravel()
    assert np.isfinite(y).all()
    views=[]
    keep=np.ones(len(y),bool)
    for raw in obj['X'].flat:
        x=sp.csr_matrix(raw,dtype='float64')
        x.sum_duplicates()
        x.eliminate_zeros()
        x.sort_indices()
        assert x.shape[0]==len(y) and np.isfinite(x.data).all()
        seen=set()
        for j in range(len(y)):
            start,end=x.indptr[j:j+2]
            key=(x.indices[start:end].tobytes(),x.data[start:end].tobytes())
            if not end>start or key in seen:
                keep[j]=False
            seen.add(key)
        views.append(x)
    return views,np.unique(y,return_inverse=True)[1],keep,len(b)-pos


HERE=Path(__file__).resolve().parent
FILES=['prepare.py','run.mjs','audit.py','../../../packages/client/src/view-review.ts','../../../docs/study-81-plan.md']
SCALES=[0.5,1,2,4,8,16,32,64]


def pack(x):
    return json.dumps(x,separators=(',',':'))


def split(n,y,keep):
    parts=[[] for _ in range(4)]
    def rank(i,role):
        return sha(f'AEN81/{n}/{role}/{i}'.encode())
    for label in range(int(y.max())+1):
        ids=sorted(np.where(keep&(y==label))[0].tolist(),key=lambda i:rank(i,'split'))
        a,b,c=[len(ids)*p//100 for p in (45,20,10)]
        assert min(a,b,c)>=1
        for group,sub in zip(parts,[ids[:a],ids[a:a+b],ids[a+b:a+b+c],ids[a+b+c:]],strict=True):
            group.extend(sub)
    return [sorted(v,key=lambda i:rank(i,'order')) for v in parts]


def grams(n,x,train,query):
    x=x.copy()
    if n in ('3Sources','BBC4view'):
        x.data=np.log1p(x.data)
        x=x.multiply(1+np.log((1+len(train))/(1+x[train].getnnz(axis=0)))).tocsr()
    elif n!='Reuters-1500':
        # Signed square root, then cosine normalization for visual descriptors.
        x.data=np.sign(x.data)*np.sqrt(np.abs(x.data))
    scale=np.sqrt(x.multiply(x).sum(axis=1).A1)
    assert np.all(scale>0)
    x=x.multiply((1/scale)[:,None]).tocsr()
    return (x[train+query]@x[train].T).toarray().round(10)


def units(scores,temp):
    e=np.exp((scores-scores.max(axis=1,keepdims=True))*temp)
    raw=e/e.sum(axis=1,keepdims=True)*4096
    a=np.floor(raw).astype(int)
    order=np.argsort(-(raw-a).round(10),axis=1,kind='stable')
    left=4096-a.sum(axis=1)
    for i,count in enumerate(left):
        a[i,order[i,:count]]+=1
    assert np.all(a.sum(axis=1)==4096)
    return a


def reports(kernel,Y,cal):
    # Three predictions on identical rows, with all targets restricted to
    # learning (Y) or historical calibration (cal).
    n=len(Y)
    dist=np.maximum(0,1-kernel)
    nonzero=dist[:n][dist[:n]>1e-10]
    width=float(np.median(nonzero)) if len(nonzero) else 1.
    def ridge(g):
        w=np.linalg.solve(g[:n]+0.25*np.eye(n),Y)
        return (g[n:]@w).round(10)
    neighbors=np.argsort(dist[n:],axis=1,kind='stable')[:,:7]
    candidates=[ridge(kernel),ridge(np.exp(-dist/width)),Y[neighbors].mean(axis=1)]
    choices,weights=[],[]
    for raw in candidates:
        def criterion(temp):
            p=units(raw[:len(cal)],temp)
            return int(np.sum((p-cal*4096)**2))
        temp=min(SCALES,key=criterion)
        choices.append(units(raw,temp))
        weights.append(temp)
    return np.stack(choices,axis=1),weights


def fit(name,views,train,others,training,calibration,size):
    grams_all=[]
    result=[]
    temps=[]
    onehot=np.eye(size,dtype=np.int64)
    for x in views:
        k=grams(name,x,train,others)
        grams_all.append(k)
        votes,scales=reports(k,onehot[training],onehot[calibration])
        result.append(votes)
        temps.append(scales)
    pooled,t=reports(np.mean(grams_all,axis=0).round(10),onehot[training],onehot[calibration])
    return dict(name=name,views=len(views),size=size,temperatures=temps+[t],
                calibration=calibration.tolist(),messages=np.stack(result+[pooled],axis=1).tolist())


def main():
    cache=Path(sys.argv[1])
    cache.mkdir(exist_ok=True,parents=True)
    mode=sys.argv[2]
    assert __debug__ and mode in ('--freeze','--blind','--verify-blind','--release','--check')
    manifest=HERE/'inputs.json'
    lock=None if mode=='--freeze' else json.loads(manifest.read_bytes())
    versions=[sys.version.split()[0],np.__version__,scipy.__version__]
    files={p:sha((HERE/p).read_text(encoding='utf8').encode()) for p in FILES}
    if lock:
        assert lock['files']==files and lock['versions']==versions
    pins,layout,targets={},[],{}
    for name in NAMES:
        path=cache/(name+'.mat')
        url=BASE+path.name
        if not path.exists():
            with urllib.request.urlopen(url,timeout=150) as f:
                body=f.read()
            assert lock and sha(body)==lock['archives'][url]
            path.write_bytes(body)
        raw=path.read_bytes()
        pins[url]=sha(raw)
        if lock:
            assert pins[url]==lock['archives'][url]
        views,y,keep,tail=decode(raw)
        assert tail==(983 if name=='BBC4view' else 0)
        parts=split(name,y,keep)
        train,cal,dev,test=parts
        size=int(y.max())+1
        info=dict(name=name,rows=len(y),counts=list(map(len,parts)),classes=size,
                  dims=[x.shape[1] for x in views],tail=tail,split=sha(pack(parts).encode()))
        layout.append(info)
        if not lock:
            continue
        assert info==lock['datasets'][len(layout)-1]
        if mode in ('--blind','--verify-blind','--check'):
            dest=HERE/'panels'/(name+'.json')
            result=fit(name,views,train,cal+dev+test,y[train],y[cal],size)
            blob=pack(result)+'\n'
            if mode=='--blind' and not dest.exists():
                dest.parent.mkdir(exist_ok=True)
                with dest.open('x',encoding='utf8',newline='\n') as f:
                    f.write(blob)
            assert dest.read_text(encoding='utf8')==blob
            print(name,'blind messages verified',flush=True)
        if mode in ('--release','--check'):
            targets[name]=y[test].tolist()
    meta=dict(archives=pins,versions=versions,files=files,datasets=layout)
    assert sum(t['counts'][3] for t in layout)==2814
    if not lock:
        assert not (HERE/'targets.json').exists() and not (HERE/'panels').exists()
        with manifest.open('x',encoding='utf8',newline='\n') as f:
            f.write(json.dumps(meta,indent=2)+'\n')
    else:
        assert meta==lock
    if targets:
        dest=HERE/'targets.json'
        if mode=='--release':
            assert (HERE/'blind.json').is_file()
            with dest.open('x',encoding='utf8',newline='\n') as f:
                f.write(pack(targets)+'\n')
        assert dest.read_text(encoding='utf8')==pack(targets)+'\n'
    print('Verified eight archive pins and disjoint splits',flush=True)


if __name__=='__main__':
    main()
