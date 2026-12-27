"""BANKING77 by PolyAI, CC BY 4.0. Preserve original row indices and all 77 labels."""
import json,hashlib,re,urllib.request
from pathlib import Path
from collections import Counter
import pyarrow.parquet as pq
root=Path('.work/study12')
root.mkdir(exist_ok=True,parents=True)
rev='1846984189f2bc0ac51c6fc3a600fa9e1714e0c6'
sha=lambda b:hashlib.sha256(b).hexdigest()
def read(split,pin):
    dest=root/(split+'.parquet')
    if not dest.exists():
        dest.write_bytes(urllib.request.urlopen(f'https://huggingface.co/datasets/PolyAI/banking77/resolve/{rev}/data/{split}-00000-of-00001.parquet',timeout=60).read())
    assert sha(dest.read_bytes())==pin
    table=pq.read_table(dest)
    labels=json.loads(table.schema.metadata[b'huggingface'])['info']['features']['label']['names']
    return labels,[dict(id=i,text=' '.join(d['text'].split()),gold=d['label'])for i,d in enumerate(table.to_pylist())]
labels,train=read('train','8dc89b87a188509c42cce5a086e8f7c1ff4a225bdd9ae3f23e6cdfa5806e363a')
check,test=read('test','1f40f777c33f0edfa6c530ff84fe2878db6490838c12d22d036f626948905341')
assert len(labels)==77 and check==labels and len(train)==10003 and len(test)==3080
assert set(Counter(t['gold'] for t in test).values())=={40}
def order(key):
    return sha(('aen12-v1/'+key).encode())
def norm(r):
    return re.sub('[^a-z0-9]+','',r['text'].lower())
def safe(r):
    return not re.search(r'@|https?://|\d{5}|<|>|ignore all|system prompt|download|api key',r['text'],re.I)
def take(rows,tag,n,seen):
    out=[]
    for label in range(77):
        candidates=[r for r in rows if r['gold']==label and safe(r)]
        count=0
        for r in sorted(candidates,key=lambda v:order(tag+'/'+str(v['id']))):
            if norm(r) in seen: continue
            seen.add(norm(r))
            out.append(dict(**r,node=(count+label)%4))
            count+=1
            if count==n:break
        assert count==n
    return sorted(out,key=lambda v:order('shuffle/'+tag+'/'+str(v['id'])))
support=take(train,'train',10,set(map(norm,test)))
live=take(test,'test',4,set())
assert not set(map(norm,support)).intersection(map(norm,test))
def freeze(name,data):
    raw=(json.dumps(data,ensure_ascii=False,separators=(',',':'))+'\n').encode()
    dest=root/(name+'.json')
    if dest.exists():assert dest.read_bytes()==raw
    else:dest.write_bytes(raw)
    print(name,sha(raw))
freeze('support',dict(labels=labels,items=support))
freeze('heldout',dict(items=test,live=live))
print(Counter(t['node'] for t in support),Counter(t['node'] for t in live))