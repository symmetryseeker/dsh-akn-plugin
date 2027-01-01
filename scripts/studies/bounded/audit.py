"""Rebuild assignments with a centralized mirror. No test labels needed."""
import gzip
import json
import sys
from pathlib import Path
from hashlib import sha256
from data import OUT,NAMES,FREQ,Q,UNIT,encode,load,excluded,rank,anchored,fingerprint


def archive(name):
    body = gzip.decompress((OUT/(name+'.json.gz')).read_bytes())
    assert sha256(body).hexdigest()==load(OUT/'lock.json')[name+'.json']
    return json.loads(body)


def initial(totals):
    assert len(totals)==5 and all(type(v)==int and 0<=v<=800*UNIT for v in totals)
    return totals.index(min(totals)) if totals[0]-min(totals)>400_000 else 0


def verify_group(group,h,m):
    bank = [card for row in group for card in row[5]]
    assert len(bank)==32
    expected = []
    for r,(key,n,base,vector,totals,history) in enumerate(group):
        span = min(3*h,n-2*h-max(4,2*m)-3)
        assert span>=3 and len(history)==4 and initial(totals)==base
        for j,(t,p,v,g,u) in enumerate(history):
            assert t==n-h-j*span//3 and initial(u)==p and len(g)==5
            assert all(type(x)==int and abs(x)<=5*UNIT for x in g) and g[p]==0
        assert len(vector)==6 and all(len(z[2])==6 for z in bank)
        distances = [sum(abs(a-b) for a,b in zip(vector,z[2],strict=True)) for z in bank]
        near = sorted(range(32),key=lambda i:(distances[i],i))
        first = [i for i in near if bank[i][1]==base]+[i for i in near if bank[i][1]!=base]
        personal = [i for i in near if i//4==r]
        fixed = [i for i in near if i%4==0 and (i//4-r)%8<4]
        def pick(indices):
            assert len(set(indices))==4
            sums = [sum(v) for v in zip(*(bank[i][3] for i in indices),strict=True)]
            best = max(range(5),key=lambda i:(sums[i],-i))
            change = sums[best]>400_000
            return [best if change else base,int(change),*indices]
        expected.append(list(map(pick,[first[:4],personal,near[:4],fixed])))
    return expected


def audit(root=None):
    saved = load(OUT/'lock.json')
    assert set(saved)=={'panels.json','counts.json','plans.ndjson','bounded.ndjson','choices.json'}
    assert fingerprint(OUT/'counts.json')==saved['counts.json']
    if root:
        for key,value in saved.items():
            if key!='choices.json':
                assert fingerprint(root/key)==value
    counts, = load(OUT/'counts.json')
    panels,choices = archive('panels'),archive('choices')
    previous = excluded()
    keys = {k:[] for k in NAMES}
    for (name,token,group),allocation in zip(panels,choices,strict=True):
        assert len(group)==8 and token==sha256(('aen104/v1/'+encode(group)).encode()).hexdigest()
        assert allocation==verify_group(group,*FREQ[name])
        keys[name].extend(row[0] for row in group)
    for name,ids in keys.items():
        info = counts[name]
        have = info['total']-info['duplicate']-info['short']-info['old']
        assert len(ids)==len(set(ids))==info['selected']==have-info['unused']==min(1024,have//8)*8
        assert not previous.intersection(ids) and ids==sorted(ids,key=rank)
        assert all(key[0]==name[0] for key in ids)
    return panels,choices


def matrices(root,panels):
    with (root/'plans.ndjson').open() as f,(root/'bounded.ndjson').open() as g:
        for name,_,rows in panels:
            h,_ = FREQ[name]
            for key,_,p,*_ in rows:
                old,scale,original = json.loads(next(f))
                new,unit,projected = json.loads(next(g))
                assert key==old==new and int(unit)==scale*Q and len(original)==len(projected)==5
                assert all(len(row)==h for row in original)
                anchored_plans = anchored(original[p],original)
                flags = []
                for base,initial_row,(result,clamped,changed) in zip(anchored_plans,original,projected,strict=True):
                    assert list(map(int,result))==base
                    assert clamped==sum(x!=y*Q for x,y in zip(base,initial_row))
                    assert changed==sum(x!=y*Q for x,y in zip(base,original[p]))
                    assert all(40*abs(x-y*Q)<=abs(x)+abs(y*Q) for x,y in zip(base,original[p]))
                    flags.append([clamped,changed])
                yield key,scale,original,anchored_plans,flags
        assert not f.read() and not g.read()


if __name__=='__main__':
    root = Path(sys.argv[1]) if len(sys.argv)>1 else None
    panels,_ = audit(root)
    print('Rebuilt',32*len(panels),'allocations',flush=True)
    if root:
        print('Verified all projections on',sum(1 for _ in matrices(root,panels)),'series')
