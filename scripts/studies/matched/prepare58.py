"""Generate a matched, within-site, session-disjoint panel. No inference."""
from collections import Counter,defaultdict
import string
import sys
from urllib.request import urlopen
from zipfile import ZipFile
from common58 import WORK,sha,compact,check,N,Q,K

URL='https://archive.ics.uci.edu/static/public/177/uji+pen+characters+version+2.zip'
DIGEST='0881b522911b99d9922820289441b50fd3d307f71cd7f9cc70e86872424a5f90'
ABC=string.digits+string.ascii_uppercase+string.ascii_lowercase


def key(s):
    return sha(('aen58/'+s).encode())


def raster(strokes):
    xy=[v for s in strokes for v in s]
    xs,ys=zip(*xy)
    x0,x1=min(xs),max(xs)
    y0,y1=min(ys),max(ys)
    side=max(1,x1-x0,y1-y0)
    def convert(x,y):
        return tuple((23*side+19*(2*v-lo-hi)+side)//(2*side)
                     for v,lo,hi in ((x,x0,x1),(y,y0,y1)))
    ink=set()
    for stroke in strokes:
        a,b=convert(*stroke[0])
        ink.add((a,b))
        for raw in stroke[1:]:
            c,d=convert(*raw)
            steps=max(abs(c-a),abs(d-b))
            for t in range(1,steps+1):
                ink.add(tuple((u*(steps-t)+v*t+steps//2)//steps for u,v in ((a,c),(b,d))))
            a,b=c,d
    out=bytearray(24*24)
    for x,y in ink:
        assert 2<=x<=21 and 2<=y<=21
        for i,u in enumerate((1,2,1)):
            for j,v in enumerate((1,2,1)):
                out[(y+i-1)*24+x+j-1]+=u*v
    return bytes(out)


def source():
    path=WORK/'uji.zip'
    if '--fetch' in sys.argv and not path.exists():
        with urlopen(URL,timeout=90) as r:
            b=r.read(10000000)
        assert sha(b)==DIGEST
        path.write_bytes(b)
    assert sha(path.read_bytes())==DIGEST
    with ZipFile(path) as z:
        lines=z.read('ujipenchars2.txt').decode('utf-8').splitlines()
    it=iter(s.strip() for s in lines if s.strip() and not s.startswith('//'))
    rows=defaultdict(dict)
    for line in it:
        prefix,ch,session=line.split()
        who,t=session.rsplit('-',1)
        assert prefix=='WORD' and t in ('01','02')
        head,n=next(it).split()
        assert head=='NUMSTROKES'
        strokes=[]
        for _ in range(int(n)):
            tag,size,mark,*coords=next(it).split()
            assert tag=='POINTS' and mark=='#' and len(coords)==2*int(size)
            pts=list(map(int,coords))
            strokes.append(list(zip(pts[::2],pts[1::2])))
        if ch in ABC:
            k=(t,ABC.index(ch))
            assert k not in rows[who]
            rows[who][k]=raster(strokes)
    assert len(rows)==2*N and all(len(r)==2*Q for r in rows.values())
    return rows


def main():
    WORK.mkdir(parents=True,exist_ok=True)
    rows=source()
    pairs=[]
    for site in ('UJI','UPV'):
        members=sorted((w for w in rows if w.split('_')[1]==site),key=lambda w:key('writer/'+w))
        assert len(members)%2==0
        pairs.extend(zip(members[::2],members[1::2]))
    train,query=bytearray(),bytearray()
    labels,answer=[],[]
    matched=Counter()
    for i,pair in enumerate(pairs):
        order=sorted(range(Q),key=lambda j:key(f'classes/{i}/{j}'))
        labels.append(order)
        for w in pair:
            for j in order:
                train.extend(rows[w]['01',j])
        flip=int(key(f'flip/{i}'),16)%2
        targets=[]
        for b in range(2):
            w=pair[b^flip]
            ids=sorted(range(Q),key=lambda j:key(f'queue/{i}/{b}/{j}'))
            targets.append(ids)
            for j in ids:
                vec=rows[w]['02',j]
                query.extend(vec)
                for v in pair:
                    for k in order:
                        if vec==rows[v]['01',k]:
                            matched['same' if w==v else 'other']+=1
        answer.append(dict(flip=flip,targets=targets))
    assert len(train)==len(query)==N*2*Q*576
    data={'train.u8':train,'queue.u8':query,'classes.json':compact(labels),'truth.json':compact(answer)}
    for k,b in data.items():
        (WORK/k).write_bytes(b)
    meta=dict(source=URL,archive=DIGEST,pools=N,classes=Q,initial=K,
              collisions=dict(matched),hashes={k:sha(b) for k,b in data.items()})
    check('inputs.json',meta,'--record')
    print('Pairs',N,'queries',N*2*Q,'exact cross-session raster matches',dict(matched))


if __name__=='__main__':
    main()
