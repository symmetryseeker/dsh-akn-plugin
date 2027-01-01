"""Independent integer replay and label-free joint opportunity audit."""
from collections import Counter
from hashlib import sha256
from itertools import combinations
import json
from math import comb
from pathlib import Path
from statistics import mean,median
import sys

HERE=Path(__file__).resolve().parent
read=lambda f:json.loads((HERE/f).read_bytes())
meta=read('inputs.json')
locked=read('blind.json')
arms='OPBFWTKGZCR'
tests=['FR','FP','FO','FB','FT','FK','FZ','FC','GF']
assert len(meta['datasets'])==13
for name,pin in meta['files'].items():
    assert sha256((HERE/name).read_text(encoding='utf8').encode()).hexdigest()==pin
assert __debug__ and locked['arms']==arms


def fit(panel):
    n=panel['views']
    labels=panel['calibration']
    columns=range(3*(n+1))
    data=[sum(row,[]) for row in panel['messages']]
    for row in data:
        assert len(row)==len(columns)
        for a in row:
            assert len(a)==panel['size'] and min(a)>=0 and sum(a)==4096
    def dot(i,j):
        return sum(sum(x*y for x,y in zip(r[i],r[j]))+4096*(4096-r[i][c]-r[j][c])
                   for r,c in zip(data,labels))
    products={(i,j):dot(i,j) for i in columns for j in columns if i<=j}
    def score(pair):
        ids,w=pair
        penalty=128**2*len(labels)*sum((3*v-8)**2 for v in w)
        return penalty+sum(x*y*products[min(i,j),max(i,j)] for i,x in zip(ids,w) for j,y in zip(ids,w))
    def select(panels):
        candidates=[(p,[x,y-x,8-y]) for p in panels for x,y in combinations(range(1,8),2)]
        ids,w=min(candidates,key=score)
        return dict(ids=ids,w=w,score=score((ids,w)))
    best=[min(range(j,j+3),key=lambda i:products[i,i]) for j in range(0,len(columns),3)]
    plans=[]
    for i,o in enumerate(best[:-1]):
        pairings=[[o,u,v] for u,v in combinations([j for j in best[:-1] if j!=o],2)]
        def error(trio):
            return sum(products[min(a,b),max(a,b)] for a in trio for b in trio)
        f=min(pairings,key=error)
        t=[o]+sorted([j for j in best[:-1] if j!=o],key=lambda j:products[j,j])[:2]
        b=select([[o]+sorted(set(range(3*i,3*i+3))-{o})])
        plans.append(dict(F=f,T=t,W=select([f]),B=b,triples=pairings))
    return best,plans,data[len(labels):]


def gate(history,n):
    wins,losses,delta=0,0,0
    for o,f,w,y in history:
        if w==f:
            continue
        wins+=int(w==y)
        losses+=int(f==y)
        delta+=(int(w==y)-int(f==y))*(1500 if o==y else 1000)
    m=wins+losses
    tail=sum(comb(m,i)*3**i*2**(m-i) for i in range(wins,m+1))
    ok=delta>10*len(history) and tail*20*n<=5**m
    return dict(count=len(history),wins=wins,losses=losses,delta=delta,weighted=ok)


def replay(panel,frozen):
    best,plans,data=fit(panel)
    assert best==frozen['champions'] and plans==frozen['plans']
    src=best[:-1]
    n=len(src)
    labels=panel['admission']
    history=[[] for _ in src]
    out=[]
    for j,row in enumerate(data):
        if j==len(labels):
            gates=[gate(a,n) for a in history]
            assert gates==frozen['gates']
        def winner(xs):
            return xs.index(max(xs))
        v=[]
        for i,p in enumerate(plans):
            o=winner(row[best[i]])
            def decide(ids,w=None):
                if w is None:
                    w=[1]*len(ids)
                scores=[sum(x*y for x,y in zip(col,w)) for col in zip(*(row[t] for t in ids))]
                z=winner(scores)
                return z if scores[z]*2>scores[o]*3 else o
            f=decide(p['F'])
            w=decide(p['W']['ids'],p['W']['w'])
            if j<len(labels):
                history[i].append((o,f,w,labels[j]))
                continue
            b=p['B']
            v.append([o,decide(b['ids']),decide(b['ids'],b['w']),f,w,decide(p['T']),
                      decide([a-a%3+2 for a in p['F']]),w if gates[i]['weighted'] else f,
                      decide(src),winner(row[best[-1]]),[decide(trio) for trio in p['triples']]])
        if v:
            out.append(v)
    assert out==frozen['choices']
    return out


def reads(a,n):
    return 0 if a in 'OC' else n-1 if a=='Z' else 2


def bound(rows):
    # Aggregate by item, never choosing different targets for different receivers.
    n=len(rows[0])
    m=comb(n-1,2)
    ceiling=[0]*11
    for block in rows:
        r,p=Counter(),Counter()
        for votes in block:
            o,private,_,f=votes[:4]
            def value(y):
                return 1500 if o==y else 1000
            assert len(votes[-1])==m
            r[f]+=value(f)*m
            p[f]+=value(f)*m
            p[private]-=value(private)*m
            for y in votes[-1]:
                r[y]-=value(y)
        for k in range(11):
            ceiling[k]+=max([0]+[k*r[y]+(10-k)*p[y] for y in set(r)|set(p)])
    return [c/(10*m*n*len(rows)) for c in ceiling]


def by_family(data):
    out={}
    for t in meta['datasets']:
        out.setdefault(t['family'],[]).append(data[t['name']])
    assert len(out)==12
    return {k:mean(v) for k,v in out.items()}


def verify():
    grid={}
    for t in meta['datasets']:
        name=t['name']
        frozen=locked['result'][name]
        path=HERE/'panels'/(name+'.json')
        assert frozen['digest']==sha256(path.read_text(encoding='utf8').encode()).hexdigest()
        panel=read(path)
        choices=replay(panel,frozen)
        _,cal,h,test=t['counts']
        assert len(panel['calibration'])==cal and len(panel['admission'])==h and len(choices)==test
        grid[name]=bound(choices)
    mixtures=[by_family({k:v[i] for k,v in grid.items()}) for i in range(11)]
    limits={k:dict(FR=mixtures[-1][k],FP=mixtures[0][k],joint=min(m[k] for m in mixtures)) for k in mixtures[0]}
    return dict(grid=grid,limits=limits,possible={a:sum(v[a]>10+1e-9 for v in limits.values()) for a in ['FR','FP','joint']})


def grade(rows,labels,n):
    out={}
    for a,z in enumerate(arms):
        acc,gain,loss=0,0,0
        for block,y in zip(rows,labels,strict=True):
            for p in block:
                choices=p[a] if z=='R' else [p[a]]
                hits=choices.count(y)
                acc+=hits
                gain+=hits if p[0]!=y else 0
                loss+=len(choices)-hits if p[0]==y else 0
        den=len(rows)*len(rows[0])*(comb(n-1,2) if z=='R' else 1)
        cost=reads(z,n)*1.125
        out[z]=dict(accuracy=acc/den,gain=gain/den,loss=loss/den,cost=cost,
                    utility=(gain*1000-loss*1500)/den-cost)
    return out


def results(bounds):
    targets=read('targets.json')
    levels,risk={},{}
    for t in meta['datasets']:
        name=t['name']
        rows=locked['result'][name]['choices']
        labels=targets[name]
        assert len(labels)==len(rows) and all(0<=k<t['classes'] for k in labels)
        n=len(t['groups'])
        levels[name]=grade(rows,labels,n)
        risk[name]=[]
        for j in range(n):
            v=grade([[r[j]] for r in rows],labels,n)
            risk[name].append({b:v['F']['utility']-v[b]['utility'] for b in 'ORP'})
    def family(a,metric):
        return by_family({k:v[a][metric] for k,v in levels.items()})
    metrics={a:{k:mean(family(a,k).values()) for k in ('accuracy','gain','loss','utility','cost')} for a in arms}
    u={a:family(a,'utility') for a in arms}
    families={k:{a:u[a][k] for a in arms} for k in u['F']}
    effects={}
    for pair in tests+['WF','GW','TR']:
        a,b=pair
        ds=sorted(row[a]-row[b] for row in families.values())
        w=sum(x>10+1e-9 for x in ds)
        effects[pair]=dict(over=w,mean=mean(ds),median=median(ds),interval=[ds[2],ds[9]],
                           negative=sum(x< -1e-9 for x in ds),worst=ds[0],
                           p=sum(comb(12,i) for i in range(w,13))/4096)
    for k,v in families.items():
        compare=bounds['limits'][k]
        for a in 'RP':
            assert v['F']-v[a]<=compare['F'+a]+1e-6
        assert min(v['F']-v[b] for b in 'RP')<=compare['joint']+1e-6
    primary=all(effects[a]['over']>=10 for a in tests[:2])
    passed=[]
    if primary:
        for a in tests[2:]:
            if effects[a]['over']<10:
                break
            passed.append(a)
    safe=all(min(r.values())>=-10-1e-9 for a in risk.values() for r in a)
    admitted=sum(g['weighted'] for d in locked['result'].values() for g in d['gates'])
    return dict(levels=levels,families=families,metrics=metrics,effects=effects,risk=risk,primary=primary,
                secondary=passed,safe=safe,admitted=admitted)


def rounded(x):
    if isinstance(x,float):
        return round(x,8)
    if isinstance(x,list):
        return [rounded(t) for t in x]
    if isinstance(x,dict):
        return {k:rounded(v) for k,v in x.items()}
    return x


def compare(file,result,write):
    path=HERE/file
    text=json.dumps(rounded(result),indent=2,sort_keys=True)+'\n'
    if write:
        with path.open('x',encoding='utf8',newline='\n') as f:
            f.write(text)
    else:
        assert path.read_text(encoding='utf8')==text


if __name__=='__main__':
    flag=sys.argv[1]
    assert flag in ('--blind','--verify-blind','--write','--check')
    diagnostic=verify()
    compare('bounds.json',diagnostic,flag=='--blind')
    print('Verified pre-scoring joint bounds', diagnostic['possible'])
    if flag in ('--write','--check'):
        report=results(diagnostic)
        compare('summary.json',report,flag=='--write')
        print('Primary, ordered passes and safety',report['primary'],report['secondary'],report['safe'])
