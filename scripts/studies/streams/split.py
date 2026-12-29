"""Recover only the untouched Study 48 writer complement. No inference."""
from pathlib import Path
import argparse
from hashlib import sha256
import json
import sqlite3
import shutil
import lzma
import sys

HERE = Path(__file__).resolve().parent
PREV = HERE.parent/'writers'
sys.path.insert(0, str(PREV))
from prepare import key, unpack, fingerprint, write, ROOT, ARCHIVE

WORK = HERE.parents[2]/'.work/study49'


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--freeze', action='store_true')
    args = parser.parse_args()
    WORK.mkdir(exist_ok=True,parents=True)
    prior = json.loads((PREV/'inputs.json').read_bytes())
    seen = set()
    for part,stride in [('train',785),('query',784)]:
        raw = (ROOT/(part+'.bin')).read_bytes()
        assert sha256(raw).hexdigest()==prior[part+'SHA256']
        seen.update(sha256(raw[j:j+784]).digest() for j in range(0,len(raw),stride))
    assert len(seen)==prior['trainRows']+prior['familiar']+prior['novel']
    old=len(seen)
    assert fingerprint(ROOT/'public.lzma')==ARCHIVE
    dbfile=WORK/'emnist.sqlite'
    if not dbfile.exists():
        with lzma.open(ROOT/'public.lzma') as src, dbfile.open('xb') as dst:
            shutil.copyfileobj(src,dst,2**20)
    db=sqlite3.connect(dbfile.resolve().as_uri()+'?mode=ro&immutable=1',uri=True)
    db.execute('pragma trusted_schema=OFF')
    writers=dict(db.execute("select client_id,num_examples from client_metadata where split_name='all_train'"))
    order=sorted(writers,key=lambda w:key('writer/'+w))
    previous=set([w for w in order if writers[w]>=64][:640])
    previous.update([w for w in order if w not in previous][:2560])
    left=[w for w in order if w not in previous]
    holders=[w for w in left if writers[w]>=100][:100]
    new=[w for w in left if w not in holders]
    assert len(previous)==3200 and len(holders)==len(new)==100

    rejected={'train':0,'test':0}
    def unique(w,part,k=None):
        raw=db.execute('select rowid,serialized_example_proto from examples where split_name=? and client_id=?',
                       ('all_'+part,w)).fetchall()
        batch=[]
        for _,row in sorted(raw,key=lambda t:key('streams/'+part+'/'+str(t[0]))):
            x,c=unpack(row)
            h=sha256(x).digest()
            if h in seen:
                rejected[part]+=1
                continue
            seen.add(h)
            batch.append((x,c))
            if k and len(batch)==k:
                break
        assert batch and (not k or len(batch)==k)
        return batch

    history,calibration,test,labels=bytearray(),bytearray(),bytearray(),bytearray()
    for w in holders+new:
        n=64 if w in holders else 0
        rows=unique(w,'train',n+32)
        for i,(x,y) in enumerate(rows):
            dest=history if i<n else calibration
            dest.extend(x)
            dest.append(y)
    sizes=[]
    for w in holders+new:
        rows=unique(w,'test')
        sizes.append(len(rows))
        for x,y in rows:
            test.extend(x)
            labels.append(y)
    db.close()
    assert len(seen)-old==12800+sum(sizes)
    spec=dict(previous=old,pools=25,senders=100,new=100,history=6400,calibration=6400,
              homeTests=sum(sizes[:100]),newTests=sum(sizes[100:]),excluded=rejected,counts=sizes)
    for name,raw in [('history',history),('calibration',calibration),('test',test),('labels',labels)]:
        (WORK/(name+'.bin')).write_bytes(raw)
        spec[name+'SHA256']=sha256(raw).hexdigest()
    path=HERE/'inputs.json'
    if args.freeze:
        assert not path.exists()
        write(path,spec)
    else:
        assert json.loads(path.read_bytes())==spec
    print({k:v for k,v in spec.items() if k!='counts' and not k.endswith('SHA256')})


if __name__=='__main__':
    main()
