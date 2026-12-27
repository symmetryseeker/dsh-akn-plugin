"""Recreate private, fixed-purpose inputs from the two upstream corpora."""
import hashlib,io,json,re,urllib.request,zipfile
from pathlib import Path
HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[2]/'.work'
D=ROOT/'study16'
D.mkdir(exist_ok=True,parents=True)
sha=lambda x:hashlib.sha256(x).hexdigest()
def ordered(ds,part,rows):
    return sorted(rows,key=lambda row:sha(f'aen15/v1/{ds}/{part}/{row[0]}'.encode()))
def save(ds,train,test,norm):
    held={norm(x) for _,x,_ in test}
    if ds=='bank':
        excluded=json.loads((HERE.parent/'intent/evidence/support.json').read_bytes())
        held.update(norm(train[item['id']][1]) for item in excluded)
    selected=[]
    for row in ordered(ds,'train',train):
        k=norm(row[1])
        if k in held:continue
        held.add(k)
        selected.append(row)
        if len(selected)==224*16:break
    assert len(selected)==3584
    raw=json.dumps(dict(train=selected,test=ordered(ds,'test',test)),ensure_ascii=False,separators=(',',':')).encode()
    f=D/(ds+'.json')
    if not f.exists():f.write_bytes(raw)
    assert raw==f.read_bytes()
    print(ds,len(selected),len(test),sha(raw))

def bank():
    import pyarrow.parquet as pq
    def rows(part,pin):
        path=ROOT/'study12'/(part+'.parquet')
        assert sha(path.read_bytes())==pin,'Run scripts/studies/intent/prepare.py first'
        return [[i,r['text'],r['label']] for i,r in enumerate(pq.read_table(path).to_pylist())]
    save('bank',rows('train','8dc89b87a188509c42cce5a086e8f7c1ff4a225bdd9ae3f23e6cdfa5806e363a'),
         rows('test','1f40f777c33f0edfa6c530ff84fe2878db6490838c12d22d036f626948905341'),lambda x:re.sub('[^a-z0-9]+','',x.lower()))

def digits():
    def rows(ext,pin,n):
        dest=D/('optdigits.'+ext)
        if not dest.exists():
            url='https://archive.ics.uci.edu/static/public/80/optical+recognition+of+handwritten+digits.zip'
            with urllib.request.urlopen(url,timeout=60) as s:
                with zipfile.ZipFile(io.BytesIO(s.read())) as z:
                    for name in ('optdigits.tra','optdigits.tes'):
                        if not (D/name).exists():(D/name).write_bytes(z.read(name))
        assert sha(dest.read_bytes())==pin
        raw=[list(map(int,line.split(','))) for line in dest.read_text().splitlines()]
        assert len(raw)==n and all(len(v)==65 and 0<=v[-1]<=9 for v in raw)
        return [[i,v[:-1],v[-1]] for i,v in enumerate(raw)]
    save('digits',rows('tra','e1b683cc211604fe8fd8c4417e6a69f31380e0c61d4af22e93cc21e9257ffedd',3823),
         rows('tes','6ebb3d2fee246a4e99363262ddf8a00a3c41bee6014c373ed9d9216ba7f651b8',1797),tuple)

if __name__=='__main__':
    bank()
    digits()
