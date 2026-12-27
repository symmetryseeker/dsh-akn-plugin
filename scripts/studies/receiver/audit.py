"""Recompute both registered comparisons from the released redacted status vectors."""
import csv,hashlib,json,math
from fractions import Fraction as Q
from itertools import groupby
from collections import Counter
from pathlib import Path

HERE=Path(__file__).resolve().parent
report=json.loads((HERE/'summary.json').read_bytes())
nodes=['MQ','OQ','MC','OC']
def rows(file,pin):
    text=(HERE/file).read_text(encoding='utf8')
    assert hashlib.sha256(text.encode()).hexdigest()==pin
    return csv.DictReader(text.splitlines())
def close(x,y):
    assert abs(float(x)-y)<1e-7,(x,y)

def read():
    reader=rows('panel.csv',json.loads((HERE/'pins.json').read_bytes())['table'])
    for i,(rank,block) in enumerate(groupby(reader,lambda r:int(r['rank']))):
        assert i==rank
        group=list(block)
        assert [r['node'] for r in group]==nodes
        assert len(set((r['task'],r['repo'],r['fixes'],r['regressions']) for r in group))==1
        x=group[0]
        f,p=int(x['fixes']),int(x['regressions'])
        assert f>=1
        show={1} if f>=2 else set()
        show.update(f+j for j in range(1,min(p,9)))
        values=[]
        for r in group:
            all_tests=r['fix']+r['reg']
            assert len(r['fix'])==f and len(r['reg'])==p
            public=[s for k,s in enumerate(all_tests,1) if k in show]
            hidden=[s for k,s in enumerate(all_tests,1) if k not in show]
            applied=r['applied']=='1'
            signal='unknown'
            if r['applied']=='0' or (applied and '-' in public):signal='fail'
            elif applied and public and set(public)=={'+'}:signal='pass'
            values.append(dict(present=int(r['present']),applied=applied,signal=signal,
                ok=bool(applied and hidden and set(hidden)=={'+'}),official=r['official']=='1',
                missing=all_tests.count('?'),extra=int(r['extra']),conflict=int(r['conflict'])))
        yield dict(rank=i,repo=x['repo'],task=x['task'],fee=len(show),extra=f>=2,total=f+p,v=values)

data=list(read())
assert len(data)==len(set(r['task'] for r in data))==500
assert sum(r['extra'] for r in data)==155
traces=iter(rows('decisions.csv',report['trace']))
def flip(r,a,b):
    x,y=r['v'][a]['ok'],r['v'][b]['ok']
    return int(y and not x),int(x and not y)
def gate(r,a,b):
    return b if r['v'][a]['signal']=='fail' and r['v'][b]['signal']=='pass' else a

hist={}
for a,n in enumerate(nodes):
    for key,val in report['reliability'][n].items():assert sum(t['v'][a][key] for t in data)==val
    for b,m in enumerate(nodes):
        if a==b:continue
        groups=hist[a,b]={}
        for r in data[:100]:
            for repo in ('all',r['repo']):
                c=groups.setdefault(repo,dict(total=0,gains=0,losses=0))
                g,l=flip(r,a,gate(r,a,b))
                c['total']+=1
                c['gains']+=g
                c['losses']+=l
        assert report['history'][n+'-'+m]==groups

def pick(a,repo):
    def score(b):
        s=hist[a,b]
        def u(k):return 2*s[k]['gains']-3*s[k]['losses'] if k in s else 0
        # Common counts across all three peers allow exact integer ranking.
        return 10*u(repo)+u('all')
    return max((b for b in range(4) if b!=a),key=score)

def metrics(ds,a,method):
    z=Counter()
    if method=='permuted':
        total=Counter(r['repo'] for r in ds)
        changed=Counter(r['repo'] for r in ds if gate(r,a,a^1)!=a)
    for r in ds:
        v=r['v']
        asked=int(v[a]['signal']=='fail')
        b=a^1
        if method=='repo':b=pick(a,r['repo'])
        if method=='global':b=pick(a,None)
        if method=='crossModel':b=a^2
        if method=='both':b=a^3
        reads=r['fee']*(1+asked)
        if method=='local':choices={a:1};asked=reads=0
        elif method=='blind':choices={b:1};asked=1;reads=0
        elif method=='permuted':
            prob=Q(changed[r['repo']],total[r['repo']])
            choices={a:1-prob,b:prob}
        elif method=='random':
            options=Counter(gate(r,a,j) for j in range(4) if j!=a)
            choices={j:Q(c,3) for j,c in options.items()}
        elif method=='localFail':choices={b if asked else a:1}
        else:choices={gate(r,a,b):1}
        z['count']+=1
        z['queries']+=asked
        z['reads']+=reads
        z['before']+=v[a]['ok']
        z['officialBefore']+=v[a]['official']
        for j,w in choices.items():
            z['switches']+=w*(a!=j)
            g,l=flip(r,a,j)
            z['gains']+=w*g
            z['losses']+=w*l
            z['correct']+=w*v[j]['ok']
            z['officialCorrect']+=w*v[j]['official']
    z['U']=z['gains']-Q(3,2)*z['losses']
    z['V']=z['U']-Q(z['queries']*10+z['reads'],1000)
    z['accuracy']=Q(z['correct'],len(ds)) if ds else 0
    return z

for study,ds,treatment,control in [('25',data,'gate','local'),('26',data[100:],'repo','random')]:
    ref=report['results'][study]
    for r in ds:
        for i,n in enumerate(nodes):
            z=next(traces)
            peer=i^1 if study=='25' else pick(i,r['repo'])
            ask=int(r['v'][i]['signal']=='fail')
            assert list(z.values())==[study,str(r['rank']),n,nodes[peer],nodes[gate(r,i,peer)],str(ask),
                str(r['fee']*(1+ask)),'-' if study=='25' else nodes[pick(i,None)],r['v'][i]['signal'],
                r['v'][peer]['signal'] if ask else '-']
    delta=0
    succeeds=True
    for i,n in enumerate(nodes):
        for arm,target in ref['stats'][n].items():
            z=metrics(ds,i,arm)
            assert set(z)==set(target)
            for k,x in target.items():close(z[k],x)
        net=metrics(ds,i,treatment)['V']
        diff=net-metrics(ds,i,control)['V']
        delta+=diff
        close(diff,ref['effects'][n])
        succeeds=succeeds and diff>0 and net>0
    close(delta,ref['delta'])
    remaining=[]
    assert set(ref['byRepo'])==set(r['repo'] for r in ds)
    for repo,grp in ref['byRepo'].items():
        sub=[r for r in ds if r['repo']==repo]
        assert len(sub)==grp['tasks']
        subtotal=0
        for i,n in enumerate(nodes):
            z=metrics(sub,i,treatment)
            z['contrast']=z['V']-metrics(sub,i,control)['V']
            subtotal+=z['contrast']
            for k,x in grp['pairs'][n].items():close(z[k],x)
        close(subtotal,grp['total'])
        close(delta-subtotal,grp['without'])
        remaining.append(delta-subtotal)
    close(min(remaining),ref['worst'])
    assert ref['pass']==(succeeds and min(remaining)>0)
    print(study,len(ds),'tasks, four directions, exact paired difference',delta,'gate',ref['pass'])
assert next(traces,None) is None
for key,layer in report['layers'].items():
    for i,n in enumerate(nodes):
        subset=[r for r in data if (r['extra']==(key=='extra') if key in ('extra','single')
                      else r['v'][i][key] and r['v'][i^1][key])]
        for arm,t in layer[n].items():
            m=metrics(subset,i,arm)
            for k,x in t.items():close(m[k],x)
cost=Q(4*sum(r['total'] for r in data[:100]),1000)
net=sum(metrics(data[100:],i,'repo')['V'] for i in range(4))
for k,x in [('historyCost',cost),('pooledAfterCost',net-cost),('extraAfterCost',delta-cost)]:
    close(x,report['sensitivity'][k])
print('Checked all 3600 decisions, historical counts, layers, costs and 12 repository omissions.')
