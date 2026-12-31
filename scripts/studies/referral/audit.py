"""Independent training, pre-read replay, then paired group-level inference."""
from collections import Counter, defaultdict
import json
from math import sqrt
from pathlib import Path
from statistics import mean, stdev
import sys

HERE=Path(__file__).resolve().parent
def load(f):
    return json.loads((HERE/f).read_bytes())


data=load('panels.json')
actual=load('choices.json')
models=load('inputs.json')['models']
assert __debug__ and len(data)==1000
history=[j for j,row in enumerate(data) if row[0]==0]
ids=range(5)
arm='OKTMVBCFAP'
order=['A-B','A-O','A-P','A-C','A-F','A-T','A-K','A-M','A-V','B-O','C-B','P-B']


def advice(i):
    role,_,u,f,nn=data[i][:5]
    assert role>0
    by={}
    for j in history:
        g=data[j][1]
        dist=sum(abs(y-x) for x,y in zip(data[j][3],f,strict=True))
        by[g]=min(by.get(g,(10**9,0)),(dist,j))
    assert nn==[j for _,j in sorted(by.values())[:15]]
    def classes(x):
        return [x]+sorted({1,2,3}-{x})
    freq=Counter(classes(data[j][2]).index(data[j][6]) for j in nn)
    return classes(u)[max(range(3),key=lambda k:freq[k])],freq[0]


suggestions={i:advice(i) for i,r in enumerate(data) if r[0]>0}


def ballot(o,x,y):
    m=x if x and x==y else o
    v=m if len({o,x,y})<3 else (x or y)
    return m,v


def design(i,r,peers):
    _,_,u,_,_,cells=data[i][:6]
    k,n=suggestions[i]
    o=cells[r][0]
    c=2*(n>=8)+(u==o)
    x,y=[cells[5*t+s][0] for t,s in enumerate(peers,1)]
    return c,[o,k,u if n>=8 else o,*ballot(o,x,y)]


def group_floors(pairs):
    values=defaultdict(list)
    for g,x in pairs:
        values[g].append(x)
    return [sum(v)//len(v) for v in values.values()]


def fit(r):
    def rank(s):
        return sum(group_floors((data[i][1],sum(10**6 for k in (s+5,s+10)
                  if data[i][5][k][0]==data[i][6])) for i in history))
    p=sorted([m for m in ids if m!=r],key=lambda m:(-rank(m),m))[:2]
    obs=[]
    for i,(phase,g,_,_,_,_,gold) in enumerate(data):
        if phase==1:
            c,a=design(i,r,p)
            rewards=[(int(x==gold)-int(a[0]==gold))*(6000 if a[0]==gold else 4000)
                     -9*(j>2) for j,x in enumerate(a)]
            obs.append((g,c,rewards))
    def sums(j,k=None):
        return group_floors((g,rew[j]) for g,c,rew in obs if k is None or k==c)
    prior=[sum(sums(j))//len(sums(j)) for j in ids]
    scores=[[(sum(sums(j,k))+6*prior[j])//(len(sums(j,k))+6) for j in ids] for k in range(4)]
    return [p,scores,prior.index(max(prior))]


plans=[fit(i) for i in ids]
assert plans==actual['plans']
cases=[]
for i,(phase,g,u,_,_,cells,_) in enumerate(data):
    if phase!=2:
        continue
    for r,(peers,scores,fixed) in enumerate(plans):
        cell=2*(suggestions[i][1]>=8)+(cells[r][0]==u)
        b=max(range(3),key=scores[cell].__getitem__)
        c=max([3,4],key=scores[cell].__getitem__)
        ask=scores[cell][c]-scores[cell][b]>40
        _,base=design(i,r,peers)
        solo=design(i,r,[r,r])[1]
        decisions=base+[base[b],base[c],base[fixed],base[c if ask else b],solo[c if ask else b]]
        line=[i,r,*peers,cell,b,c,fixed,2*ask,*decisions]
        assert line==actual['result'][len(cases)]
        cases.append((i,r,peers,fixed,ask,decisions))
assert len(cases)==len(actual['result'])==2710


# Test gold enters only after every decision is checked.
buckets=defaultdict(lambda:defaultdict(lambda:defaultdict(list)))
flow=Counter()
for i,r,p,fixed,ask,decisions in cases:
    _,g,u,_,_,cells,gold=data[i]
    flow['asked']+=ask
    flow['changed_local']+=decisions[-2]!=decisions[5]
    flow['changed_private']+=decisions[-2]!=decisions[-1]
    for name,v in zip(arm,decisions,strict=True):
        spend=name in 'MVC' or (name=='F' and fixed>2) or (name in 'AP' and ask)
        tokens=cells[r][1]
        if spend:
            tokens+=sum(cells[5*t+s][1] for t,s in enumerate([r,r] if name=='P' else p,1))
        gain=int(v==gold!=decisions[0])
        harm=int(v!=gold==decisions[0])
        score=1000*gain-1500*harm-2.25*spend
        row=[score,v==gold,gain,harm,int(spend),tokens,v==u,v==0]
        for key in ('all',models[r],'ambiguous' if u==gold else 'clear'):
            buckets[key][name][g].append(row)


def interval(a,b,z=1.96):
    assert a.keys()==b.keys()
    xs=[a[g]-b[g] for g in a]
    m=mean(xs)
    radius=z*stdev(xs)/sqrt(len(xs))
    return [round(x,5) for x in (m,m-radius,m+radius)]


def report(key,b):
    metrics,means={},{}
    for a,groups in b.items():
        grouped={g:[mean(xs) for xs in zip(*rows)] for g,rows in groups.items()}
        means[a]={g:row[0] for g,row in grouped.items()}
        fields='utility accuracy gain harm request tokens unknown invalid'.split()
        metrics[a]=dict(zip(fields,[round(mean(x),7) for x in zip(*grouped.values())],strict=True))
        metrics[a]['micro']=round(mean(row[0] for rows in groups.values() for row in rows),7)
    pairs={k:interval(means[k[0]],means[k[2]]) for k in order}
    bounds={a:interval(means['A'],means[a],2.87)[1] for a in ('BO' if key in models else 'B')}
    return dict(groups=len(b['A']),items=sum(len(x) for x in b['A'].values())//(1 if key in models else 5),
                metrics=metrics,paired=pairs,lower=bounds)


out={k:report(k,b) for k,b in buckets.items()}
assert out['all']['groups']==115 and out['all']['items']==542
d=out['all']['paired']
out['primary']=all(d[k][1]>10 for k in order[:3])
out['safety']=all(v>=-10 for k in models+['ambiguous','clear'] for v in out[k]['lower'].values())
out['passed']=[]
if out['primary']:
    for k in order[3:7]:
        if d[k][1]<=10:
            break
        out['passed'].append(k)
out['flow']=flow
text=json.dumps(out,indent=2,sort_keys=True)+'\n'
dest=HERE/'summary.json'
if sys.argv[1:]==['--write']:
    with dest.open('x',encoding='utf8',newline='\n') as f:
        f.write(text)
else:
    assert not sys.argv[1:] and dest.read_text(encoding='utf8')==text
print('Independent training, choices and utility verified',d)
print('Primary, safety, sequential passes',out['primary'],out['safety'],out['passed'])
