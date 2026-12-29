"""Post-release raw-source audit. No imports from our split or raster implementation."""
from hashlib import sha256
import gzip
import json
from pathlib import Path
import re
from zipfile import ZipFile

D=Path(__file__).resolve().parent
P=D.parents[2]/'.work'/'study58'/'uji.zip'
SPEC=json.loads((D/'inputs.json').read_bytes())


def order(*parts):
    return sha256('/'.join(['aen58',*map(str,parts)]).encode()).digest()


def draw(strokes):
    x,y=zip(*(p for curve in strokes for p in curve))
    span=max(max(x)-min(x),max(y)-min(y),1)
    center=(min(x)+max(x),min(y)+max(y))
    dots=set()
    for curve in strokes:
        points=[tuple(12+(19*(2*p-c))//(2*span) for p,c in zip(pt,center)) for pt in curve]
        dots.add(points[0])
        for (x0,y0),(x1,y1) in zip(points,points[1:]):
            dx,dy=x1-x0,y1-y0
            n=max(abs(dx),abs(dy))
            for step in range(n):
                dots.add((x0+(2*step*dx+n)//(2*n),y0+(2*step*dy+n)//(2*n)))
            dots.add((x1,y1))
    pixels=[0]*576
    for i,j in dots:
        pixels[24*j+i]=1
    temp=[0]+[pixels[j-1]+2*pixels[j]+pixels[j+1] for j in range(1,575)]+[0]
    return bytes([0]*24+[temp[j-24]+2*temp[j]+temp[j+24] for j in range(24,552)]+[0]*24)


def audit():
    assert sha256(P.read_bytes()).hexdigest()==SPEC['archive']
    with ZipFile(P) as archive:
        text=archive.read('ujipenchars2.txt').decode().replace('\r','')
    raw={}
    chunks=re.split(r'(?m)^WORD ',text)
    assert len(chunks)==11641
    for chunk in chunks[1:]:
        heading,*rest=chunk.splitlines()
        ch,writer=heading.split()
        if not (ch.isascii() and ch.isalnum()):
            continue
        who,t=writer.rsplit('-',1)
        curves=[]
        for row in rest:
            if row.lstrip().startswith('POINTS'):
                values=iter(map(int,row.split('#')[1].split()))
                curves.append(list(zip(values,values)))
        key=(who,int(t),ch)
        assert key not in raw
        raw[key]=draw(curves)
    assert len(raw)==7440
    alphabet=sorted({k[2] for k in raw})
    assert len(alphabet)==62
    writers=set(w for w,_,_ in raw)
    assert len(writers)==60
    people=sorted(writers,key=lambda w:(w.split('_')[1],order('writer',w)))
    train,test=[],[]
    labels=[]
    target=json.loads(gzip.decompress((D/'labels.gz').read_bytes()))
    for i in range(30):
        pair=people[2*i:2*i+2]
        assert pair[0].split('_')[1]==pair[1].split('_')[1]
        train_order=sorted(range(62),key=lambda j:order('classes',i,j))
        labels.append(train_order)
        mode=order('flip',i)[-1]%2
        assert mode==target[i]['flip']
        for w in pair:
            train.extend(raw[w,1,alphabet[j]] for j in train_order)
        for b,w in enumerate(pair[::-1] if mode else pair):
            indices=sorted(range(62),key=lambda j:order('queue',i,b,j))
            assert indices==target[i]['targets'][b]
            test.extend(raw[w,2,alphabet[j]] for j in indices)
        assert not set(train[-124:]).intersection(test[-124:])
    files={'classes.json':json.dumps(labels,separators=(',',':')).encode(),
           'train.u8':b''.join(train),'queue.u8':b''.join(test),
           'truth.json':json.dumps(target,separators=(',',':')).encode()}
    assert {k:sha256(v).hexdigest() for k,v in files.items()}==SPEC['hashes']
    print('Reproduced all four commitments from 7440 raw records, 30 disjoint same-site pairs')


if __name__=='__main__':
    audit()
