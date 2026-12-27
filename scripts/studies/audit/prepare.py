"""Create the two offline panels. No model requests, no target feedback."""
import hashlib, io, json, re, urllib.request, zipfile
from pathlib import Path
import pyarrow.parquet as pq

HERE=Path(__file__).resolve().parent
WORK=HERE.parents[2]/'.work'
OUT=WORK/'study18'
OUT.mkdir(parents=True,exist_ok=True)
sha=lambda b:hashlib.sha256(b).hexdigest()

def pinned(path,digest):
    raw=path.read_bytes()
    if sha(raw)!=digest:
        raise ValueError('Input changed: '+path.name)
    return raw

def ordered(name,part,rows):
    return sorted(rows,key=lambda r:sha(f'aen18/{name}/{part}/{r[0]}'.encode()))

def save(name,train,test,n):
    assert len(train)==3584 and len(test)==n
    assert len({i for i,_,_ in train+test})==3584+n
    raw=json.dumps(dict(train=train,test=test),ensure_ascii=False,separators=(',',':')).encode()
    path=OUT/(name+'.json')
    if not path.exists():
        with path.open('xb') as f:f.write(raw)
    if path.read_bytes()!=raw:
        raise ValueError('Panel changed')
    print(name,len(train),n,sha(raw))

def bank():
    from_old=json.loads(pinned(WORK/'study16/bank.json','3e1d0af9858852cff74242399c847868bbe3e777ca20e6356f5cd80618a5700d'))
    prior=json.loads(pinned(WORK/'study17/targets.json','2a9a4889b7246b8735ca93ab5073da063fa9e2743016b21349436da0a358b8f1'))
    path=WORK/'study12/train.parquet'
    pinned(path,'8dc89b87a188509c42cce5a086e8f7c1ff4a225bdd9ae3f23e6cdfa5806e363a')
    rows=[[i,r['text'],r['label']] for i,r in enumerate(pq.read_table(path).to_pylist())]
    norm=lambda s:re.sub('[^a-z0-9]+','',s.lower())
    held={norm(x) for _,x,_ in from_old['train']+from_old['test']+prior}
    baseline=json.loads((HERE.parent/'intent/evidence/support.json').read_bytes())
    held.update(norm(rows[r['id']][1]) for r in baseline)
    selected=[]
    for item in ordered('bank','test',rows):
        key=norm(item[1])
        if key in held:continue
        held.add(key)
        selected.append(item)
    assert len(selected)==2516
    save('bank',from_old['train'],selected[:2048],2048)

def letter():
    path=OUT/'letter-recognition.data'
    pin='2b89f3602cf768d3c8355267d2f13f2417809e101fc2b5ceee10db19a60de6e2'
    if not path.exists():
        with urllib.request.urlopen('https://archive.ics.uci.edu/static/public/59/letter+recognition.zip',timeout=60) as r:
            with zipfile.ZipFile(io.BytesIO(r.read())) as z:raw=z.read(path.name)
        if sha(raw)!=pin:raise ValueError('Unexpected UCI data')
        with path.open('xb') as f:f.write(raw)
    rows=[]
    for i,line in enumerate(pinned(path,pin).decode().splitlines()):
        y,*fields=line.split(',')
        x=list(map(int,fields))
        assert len(x)==16 and all(0<=v<=15 for v in x) and 'A'<=y<='Z'
        rows.append([i,x,ord(y)-65])
    assert len(rows)==20000
    test=ordered('letter','test',rows[16000:])
    seen={tuple(x) for _,x,_ in test}
    assert len(seen)==3917
    train=[]
    for row in ordered('letter','train',rows[:16000]):
        x=tuple(row[1])
        if x not in seen:
            train.append(row)
            seen.add(x)
    assert len(train)==14751
    save('letter',train[:3584],test,4000)

if __name__=='__main__':
    bank()
    letter()
