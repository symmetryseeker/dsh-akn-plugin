"""Study 102. All model inputs are training prefixes, scores in micro-points."""
import csv
import json
import math
from decimal import Decimal
from fractions import Fraction
from hashlib import sha256, sha1
from pathlib import Path

HERE = Path(__file__).resolve().parent
FREQ = dict(Yearly=(6,1),Quarterly=(8,4),Monthly=(18,12),
            Weekly=(13,52),Daily=(14,7),Hourly=(48,24))
ARMS = 'DPHFEN'
UNIT = 1_000_000
CAP = 512


def encode(data):
    return json.dumps(data,separators=(',',':'),allow_nan=False)


def load(path):
    return json.loads(path.read_bytes())


def fingerprint(path):
    return sha256(path.read_bytes().replace(b'\r\n',b'\n')).hexdigest()


def rows(root,name,part):
    key = f'{part}/{name}-{part.lower()}.csv'
    size,digest = load(HERE/'inputs.json')['blobs'][key]
    path = root/key
    assert size==path.stat().st_size
    check = sha1(f'blob {size}\0'.encode())
    with path.open('rb') as stream:
        for chunk in iter(lambda:stream.read(1<<20),b''):
            check.update(chunk)
    assert check.hexdigest()==digest,key
    with path.open(encoding='utf-8-sig',newline='') as f:
        table = csv.reader(f)
        next(table)
        seen = set()
        for row in table:
            key = row[0].strip()
            assert key[0]==name[0] and key[1:].isdigit() and key not in seen
            seen.add(key)
            while not row[-1].strip():
                row.pop()
            data = tuple(Decimal(a.strip()) for a in row[1:])
            assert data and all(a.is_finite() for a in data),key
            yield key,data


def integers(data):
    scale = 10**max(0,-min(x.as_tuple().exponent for x in data))
    out = [int(x*scale) for x in data]
    assert all(x*scale==i for x,i in zip(data,out,strict=True))
    return out,scale


def assign(root,name):
    h,m = FREQ[name]
    unique = {}
    total = short = 0
    for key,data in rows(root,name,'Train'):
        total += 1
        if len(data)<h+3+max(4,2*m):
            short += 1
            continue
        # Canonical exact values including signed zero and trailing decimals.
        identity = sha256('|'.join(str(v.normalize()) if v else '0' for v in data).encode()).digest()
        if identity not in unique or key<unique[identity][0]:
            unique[identity] = (key,data)
    ordered = sorted(unique.values(),key=lambda e:(sha256(('aen102/'+e[0]).encode()).digest(),e[0]))
    limit = min(len(ordered)//8,CAP)*8
    return ordered[:limit],dict(total=total,short=short,duplicates=total-short-len(unique),
                                unused=len(unique)-limit,selected=limit)


def quant(a,b):
    d = abs(a)+b
    return (20_000*a+d)//(2*d) if d else 0


def predict(x,h,m):
    # Integer numerators under one common denominator for all arms.
    t = len(x)
    w,l = min(t-1,2*h),min(t,6)
    den = 2*w*l
    last = x[-1]*den
    trend = (x[-1]-x[-w-1])*l
    avg = sum(x[-l:])*2*w
    z = x[-min(t,3*h+2*m):]
    n = len(z)
    d = sum(abs(a-b) for a,b in zip(z,z[1:]))
    lag = sum(abs(a-b) for a,b in zip(z,z[m:]))
    base = [[last,x[-m+k%m]*den,avg,last+trend*min(2*k+2,h)] for k in range(h)]
    spread = sum(max(row)-min(row) for row in base)
    shift = sum(row[1]-last for row in base)
    f = [quant(d*n,sum(map(abs,z))*(n-1)),quant(z[-1]-z[0],d),
         quant(lag*(n-1),d*(n-m)),quant((z[-1]*n-sum(z))*(n-1),n*d),
         quant(spread*(n-1),d*h*den),quant(shift*(n-1),d*h*den)]
    matrix = [[4*sum(b),*[sum(b)+12*j for j in b],16*last] for b in base]
    return f,16*den,list(zip(*matrix))


def smape(y,p):
    assert len(y)==len(p)>0
    pairs = [(200*UNIT*abs(a-b),abs(a)+abs(b)) for a,b in zip(y,p) if a or b]
    estimate = math.fsum(n/d for n,d in pairs)/len(y)
    if abs(estimate%1-.5)<1e-5:
        return int(sum((Fraction(n,d) for n,d in pairs),Fraction())/len(y)+Fraction(1,2))
    return math.floor(estimate+.5)


def history(key,data,h,m):
    x,scale = integers(data)
    n = len(x)
    span = min(3*h,n-h-max(4,2*m))
    cards = []
    for j in range(4):
        t = n-h-j*span//3
        f,den,plans = predict(x[:t],h,m)
        actual = [v*den for v in x[t:t+h]]
        loss = [smape(actual,y) for y in plans[:5]]
        cards.append([f,[loss[0]-z for z in loss[1:]]])
    f,den,plans = predict(x,h,m)
    return [key,n,f,cards],[key,scale*den,plans]


def write_rows(path,items):
    with path.open('w',encoding='utf8',newline='\n') as f:
        f.write('[\n')
        for index,row in enumerate(items):
            if index:
                f.write(',\n')
            f.write(encode(row))
        f.write('\n]\n')
