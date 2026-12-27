"""Generate the smallest sufficient candidate set for every predeclared scope."""
from pathlib import Path
import hashlib, io, urllib.request, zipfile, sys
import numpy as np

HERE=Path(__file__).resolve().parent
WORK=HERE.parents[2]/'.work/study22'
WORK.mkdir(parents=True,exist_ok=True)
sha=lambda b:hashlib.sha256(b).hexdigest()
sources={
    'sat':('146/statlog+landsat+satellite',
      ('sat.trn','e896dc88a960fa2404160fc4c3cb3dc53fcf4afd80ba920bf2d261bd42d12613',4435),
      ('sat.tst','4b9167b8a92baafafed7c8809aef86d0683a5e685c19d98d119fa6974f0f2479',2000)),
    'pen':('81/pen+based+recognition+of+handwritten+digits',
      ('pendigits.tra','e2b9eb9f0d0467e2b64a4816a3420edf2b8043447576f4b84337aba44a9f97d3',7494),
      ('pendigits.tes','8bd03229c5c5291fefe43e45465dd948d2645bf23328b9d993e0b777666b2015',3498))}
def table(ds,part,info):
    path,pin,n=info
    file=WORK/path
    if not file.exists():
        url='https://archive.ics.uci.edu/static/public/'+sources[ds][0]+'.zip'
        with urllib.request.urlopen(url,timeout=60) as r:
            with zipfile.ZipFile(io.BytesIO(r.read())) as z:raw=z.read(path)
        if sha(raw)!=pin:raise ValueError('Archive changed')
        with file.open('xb') as f:f.write(raw)
    raw=file.read_bytes()
    if sha(raw)!=pin:raise ValueError('Input changed')
    data=np.loadtxt(io.BytesIO(raw),delimiter=',' if ds=='pen' else None,dtype=np.int64)
    assert data.shape==(n,17 if ds=='pen' else 37)
    if ds=='sat':
        data[:,-1]=[[1,2,3,4,5,7].index(y) for y in data[:,-1]]
    order=sorted(range(n),key=lambda i:sha(f'aen22/{ds}/{part}/{i}'.encode()))
    return data,order

def build(ds):
    train,idx=table(ds,'train',sources[ds][1])
    test,targets=table(ds,'test',sources[ds][2])
    assert len(set(map(tuple,np.concatenate([train[:,:-1],test[:,:-1]]))))==len(train)+len(test)
    header=['epoch','kind','self','id','gold']
    header.extend(f'{k}{n}_{j}' for n in range(4) for j in range(3) for k in ('id','distance','y'))
    rows=[','.join(header)]
    shards=[[] for _ in range(4)]
    for t in range(16):
        block=idx[t*224:t*224+224]
        for i,k in enumerate(block[:192]):shards[i%4].append(k)
        group=[('probe',i%4,k) for i,k in enumerate(block[192:])]
        group.extend(('test',i%4,k) for i,k in enumerate(targets) if i*16//len(test)==t)
        # Distances never include labels. Numeric row ids break ties.
        q=np.stack([(test if role=='test' else train)[k,:-1] for role,n,k in group])
        out=[list((t,role,n,k,(test if role=='test' else train)[k,-1])) for role,n,k in group]
        for shard in shards:
            ids=np.array(sorted(shard))
            h=train[ids,:-1]
            dist=(q*q).sum(1)[:,None]+(h*h).sum(1)[None,:]-2*(q@h.T)
            picks=np.argsort(dist,axis=1,kind='stable')[:,:3]
            for i,top in enumerate(picks):
                for j in top:out[i].extend((ids[j],dist[i,j],train[ids[j],-1]))
        for row in out:rows.append(','.join(map(str,row)))
    csv=('\n'.join(rows)+'\n').encode()
    path=HERE/(ds+'.csv')
    if '--write' in sys.argv:
        with path.open('xb') as f:f.write(csv)
    assert path.read_bytes().replace(b'\r\n',b'\n')==csv
    print(ds,len(rows)-1,sha(csv))
if __name__=='__main__':
    for code in sources:build(code)
