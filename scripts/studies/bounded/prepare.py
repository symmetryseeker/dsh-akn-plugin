"""Training-only builder. A private policy is fitted anew at each outer cutoff."""
from data import OUT,NAMES,FREQ,UNIT,Q,rank,rows,integers,smape,predict,load,encode,write_rows,anchored,excluded
from hashlib import sha256
import sys
from pathlib import Path


def sample(inputs,name,previous):
    h,m = FREQ[name]
    unique = {}
    count = 0
    for key,data in rows(inputs,name,'Train'):
        count += 1
        code = sha256('|'.join(str(v.normalize()) if v else '0' for v in data).encode()).digest()
        if code not in unique or key<unique[code][0]:
            unique[code] = key,data
    previous_keys = {k for k in previous if k.startswith(name[0])}
    assert {k for k,_ in unique.values() if k in previous}==previous_keys
    candidates = [(k,x) for k,x in unique.values() if k not in previous and len(x)>=2*h+6+max(4,2*m)]
    candidates.sort(key=lambda r:rank(r[0]))
    size = min(1024,len(candidates)//8)*8
    stats = dict(total=count,duplicate=count-len(unique),old=len(previous_keys),
                 short=len(unique)-len(previous_keys)-len(candidates),unused=len(candidates)-size,selected=size)
    return stats,candidates[:size]


def generate(key,data,h,m):
    x,scale = integers(data)
    n = len(x)
    minimum = max(4,2*m)
    cache = {}
    def project(t):
        if t not in cache:
            f,den,v = predict(x[:t],h,m)
            losses = None
            if t<n:
                assert t+h<=n
                truth = [y*den for y in x[t:t+h]]
                losses = [smape(truth,row) for row in v[:5]]
            cache[t] = (f,den,v[:5],losses)
        return cache[t]
    def private(t):
        span = min(3*h,t-h-minimum)
        assert span>=3
        inner = [t-h-j*span//3 for j in range(4)]
        assert min(inner)>=minimum and max(inner)+h<=t
        sums = [sum(w) for w in zip(*(project(k)[3] for k in inner),strict=True)]
        p = sums.index(min(sums)) if sums[0]-min(sums)>400_000 else 0
        f,den,forecasts,losses = project(t)
        return p,f,den,forecasts,losses,sums
    cards = []
    span = min(3*h,n-2*h-minimum-3)
    assert span>=3
    for j in range(4):
        t = n-h-j*span//3
        p,f,den,forecasts,losses,totals = private(t)
        actual = [y*den*Q for y in x[t:t+h]]
        benefit = [losses[p]-smape(actual,row) for row in anchored(forecasts[p],forecasts)]
        assert max(map(abs,benefit))<=5*UNIT and benefit[p]==0
        cards.append([t,p,f,benefit,totals])
    p,f,den,forecasts,_,totals = private(n)
    return [key,n,p,f,totals,cards],[key,den*scale,forecasts]


def prepare(inputs,root):
    root.mkdir(exist_ok=True,parents=True)
    previous = excluded()
    panels,counts = [],{}
    with (root/'plans.ndjson').open('w',encoding='ascii',newline='\n') as out:
        for name in NAMES:
            stats,records = sample(inputs,name,previous)
            counts[name] = stats
            print(name,stats,flush=True)
            assert stats['selected']>0
            for i in range(0,len(records),8):
                group = []
                for key,series in records[i:i+8]:
                    entry,plan = generate(key,series,*FREQ[name])
                    group.append(entry)
                    out.write(encode(plan)+'\n')
                token = sha256(('aen104/v1/'+encode(group)).encode()).hexdigest()
                panels.append([name,token,group])
            del records
    write_rows(root/'panels.json',panels)
    write_rows(root/'counts.json',[counts])
    print(len(panels),'disjoint eight-node networks')


if __name__=='__main__':
    prepare(*map(Path,sys.argv[1:3]))
