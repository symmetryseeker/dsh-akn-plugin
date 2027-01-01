"""Independent policy, payload and stop audit. Only score.py requests the evaluation labels."""
from hashlib import sha256
from itertools import combinations,product
import json,sys
from math import comb
from pathlib import Path
from statistics import mean

HERE=Path(__file__).resolve().parent
read=lambda p:json.loads((HERE/p).read_bytes())
PANEL='../channels/panels/'
ARMS='OPTFVDSR'


def check_pins():
    assert __debug__
    for f,h in read('pins.json').items():
        assert sha256((HERE/f).read_text(encoding='utf8').encode()).hexdigest()==h,f


def encode(v,op):
    if op==2:
        return bytes(x%256 for x in v[:-1])
    if op==1:
        v=[x//256 for x in v]
        v=v+[16-sum(v)]
    count=comb(sum(v)+len(v)-1,len(v)-1)
    width=((count-1).bit_length()+7)//8
    rank=sum(comb(sum(v[:i])+i-1,i) for i in range(1,len(v)))
    return rank.to_bytes(width,'big')


def winner(v):
    return v.index(max(v))


def choose(x,a,b):
    o=winner(x)
    s=list(map(sum,zip(x,a,b,strict=True)))
    k=winner(s)
    return k if 2*s[k]>3*s[o] else o


def limits(box,mass):
    low,high=box
    return [(max(a,mass-sum(high)+b),min(b,mass-sum(low)+a)) for a,b in zip(low,high)]


def certified(x,boxes,mass=4096):
    # A fixed completion must withstand every rival at its best versus that
    # completion's answer at its worst, including the original's override rule.
    o=winner(x)
    bounds=[limits(b,mass) for b in boxes]
    lo=[a+sum(z[k][0] for z in bounds) for k,a in enumerate(x)]
    hi=[a+sum(z[k][1] for z in bounds) for k,a in enumerate(x)]
    if all(2*v<=3*lo[o] for j,v in enumerate(hi) if j!=o):
        return o
    for j,v in enumerate(lo):
        if j!=o and 2*v>3*hi[o] and all((v,-j)>(w,-k) for k,w in enumerate(hi) if k!=j):
            return j
    return None


def wire(local,ids,row,flow):
    n=len(local)
    result=[]
    expected=choose(local,*(row[j] for j in ids))
    for schedule in [[0,3],[0,3],[1,4,2,5]]:
        boxes=[([0]*n,[4096]*n) for _ in ids]
        size,path=0,[]
        for step in schedule:
            pos,op=divmod(step,3)
            if op==2 and all(a==b for a,b in limits(boxes[pos],4096)):
                continue
            source=ids[pos]
            y=row[source]
            packet=encode(y,op)
            flow.update(bytes([source,op])+packet)
            size+=1+len(packet)
            path.append(step)
            if op==1:
                low=[q-q%256 for q in y]
                boxes[pos]=(low,[min(4096,v+255) for v in low])
            else:
                boxes[pos]=(y,y)
            if result or len(path)==2:
                label=certified(local,boxes)
                if label is not None:
                    assert label==expected
                    break
        else:
            raise AssertionError('no stop')
        result.append([size,path])
    return result


def verify_dataset(t,record,raw,truth):
    n,h=t['counts'][1:3]
    assert len(truth)==n and len(raw)==n+h
    views=range(len(t['groups']))
    def loss(v,y,m=1):
        return sum((q-4096*m*int(y==k))**2 for k,q in enumerate(v))
    methods=[min(range(3),key=lambda m:sum(loss(raw[j][a][m],y) for j,y in enumerate(truth))) for a in views]
    assert methods==record['methods']
    data=[[r[a][m] for a,m in enumerate(methods)] for r in raw]
    for r in data:
        assert all(len(v)==t['classes'] and sum(v)==4096 and min(v)>=0 for v in r)
    hist=data[:n]
    risk=[sum(loss(r[i],y) for r,y in zip(hist,truth)) for i in views]
    flow=sha256()
    assert len(record['cases'])==len(views)
    for i,case in enumerate(record['cases']):
        allowed=[a for a in views if a!=i]
        pairs=list(combinations(allowed,2))
        effects,risks={},{}
        for a,b in pairs:
            effects[a,b]=[]
            risks[a,b]=0
            for r,y in zip(hist,truth):
                arm=choose(r[i],r[a],r[b])
                correct=winner(r[i])==y
                effects[a,b].append((int(arm==y)-int(correct))*(1500 if correct else 1000))
                risks[a,b]+=loss(list(map(sum,zip(r[i],r[a],r[b]))),y,3)
        T=sorted(allowed,key=risk.__getitem__)[:2]
        F=min(pairs,key=risks.__getitem__)
        V=min(pairs,key=lambda p:(-sum(effects[p]),risks[p]))
        assert [T,list(F),list(V)]==[case[k] for k in 'TFV']
        assert len(case['rows'])==h
        for j,r in enumerate(data[n:]):
            def distance(k):
                return sum((x-y)**2 for x,y in zip(hist[k][i],r[i]))
            nn=sorted(range(n),key=distance)[:11]
            values={p:sum(effects[p])*8+n*sum(effects[p][k] for k in nn) for p in pairs}
            best=min(pairs,key=lambda p:(-values[p],risks[p]))
            D=sorted(best,key=risk.__getitem__)
            score=values[best]
            den=n*(len(nn)+8)
            o=winner(r[i])
            def act(pair):
                return choose(r[i],*(r[z] for z in pair))
            d=act(D)
            P=choose(r[i],*(v for k,v in enumerate(raw[n+j][i]) if k!=methods[i]))
            actions=[o,P,act(T),act(F),act(V),d,d if score*4>9*den else o,list(map(act,pairs))]
            expected=[D,score,den,actions,wire(r[i],D,r,flow)]
            assert case['rows'][j]==expected,(t['name'],i,j)
    assert flow.hexdigest()==record['digest']


def bounds(cases):
    # Same hidden label for every receiver of a particular query.
    n=len(cases)
    ceiling=changed=budget=0
    for row in zip(*(c['rows'] for c in cases),strict=True):
        effects={}
        for pair,_,_,(o,_,t,_,_,d,_,_),_ in row:
            changed+=int(t!=d)
            budget+=1
            effects[t]=effects.get(t,0)-(1500 if t==o else 1000)
            effects[d]=effects.get(d,0)+(1500 if d==o else 1000)
        ceiling+=max([0,*effects.values()])
    return dict(ceiling=ceiling/budget,changed=changed,count=budget)


def groups(tasks,vals):
    d={}
    for t in tasks:
        d.setdefault(t['family'],[]).append(vals[t['name']])
    assert len(d)==12
    return {k:mean(v) for k,v in d.items()}


def audit():
    check_pins()
    tasks=read('../channels/inputs.json')['datasets']
    routes=read('routes.json')
    assert routes['arms']==ARMS and len(tasks)==len(routes['results'])==13
    out={}
    for t in tasks:
        name=t['name']
        p=read(PANEL+name+'.json')
        record=routes['results'][name]
        verify_dataset(t,record,p['messages'][:sum(t['counts'][1:3])],p['calibration'])
        out[name]=bounds(record['cases'])
    ceilings=groups(tasks,{k:v['ceiling'] for k,v in out.items()})
    return dict(datasets=out,families=ceilings,possible=sum(v>10+1e-9 for v in ceilings.values()))


def save(name,value,create):
    text=json.dumps(value,sort_keys=True,indent=2)+'\n'
    file=HERE/name
    if create:
        with file.open('x',encoding='utf8',newline='\n') as f:
            f.write(text)
    assert file.read_text(encoding='utf8')==text,name


def synthetic():
    # Enumerate all ways to complete a coarse vector in two small simplexes.
    for n,mass,step in [(2,8,3),(3,6,3),(4,4,2)]:
        vectors=[v for v in product(range(mass+1),repeat=n) if sum(v)==mass]
        bins={}
        for v in vectors:
            low=tuple(q-q%step for q in v)
            bins.setdefault((low,tuple(min(mass,q+step-1) for q in low)),[]).append(v)
        bins[((0,)*n,(mass,)*n)]=vectors
        for x,a,b in product(vectors,bins,bins):
            completions={choose(x,u,v) for u in bins[a] for v in bins[b]}
            expected=next(iter(completions)) if len(completions)==1 else None
            assert certified(x,[a,b],mass)==expected
    print('All small simplex completions match the early-stop theorem')


if __name__=='__main__':
    assert __debug__ and sys.argv[1] in ('--synthetic','--freeze','--check')
    if sys.argv[1]=='--synthetic':
        synthetic()
    else:
        summary=audit()
        save('opportunity.json',summary,sys.argv[1]=='--freeze')
        print('Replayed plans, paths, packets and label-free D-T upper bounds',summary['possible'])
