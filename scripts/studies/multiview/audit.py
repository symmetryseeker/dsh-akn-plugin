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
arms='OPAFSKZC'
comparators='OPSFKZC'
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
        a=select(pairings)
        k=select([[z-z%3+2 for z in a['ids']]])
        p=select([[o]+sorted(set(range(3*i,3*i+3))-{o})])
        plans.append(dict(A=a,P=p,K=k))
    return best,plans,data[len(labels):]


def replay(panel,frozen):
    best,plans,data=fit(panel)
    assert best==frozen['champions'] and plans==frozen['plans']
    out=[]
    for row in data:
        def winner(xs):
            return xs.index(max(xs))
        v=[]
        for i,p in enumerate(plans):
            o=winner(row[best[i]])
            def decide(ids,w):
                scores=[sum(x*y for x,y in zip(col,w)) for col in zip(*(row[t] for t in ids))]
                j=winner(scores)
                return j if scores[j]*2>scores[o]*3 else o
            def act(a):
                return decide(p[a]['ids'],p[a]['w'])
            src=best[:-1]
            v.append([o,act('P'),act('A'),decide(p['A']['ids'],[1]*3),
                      decide((src[i:]+src[:i])[:3],[1]*3),act('K'),
                      decide(src,[1]*len(src)),winner(row[best[-1]])])
        out.append(v)
    assert out==frozen['choices']
    return out


def reads(arm,n):
    return 0 if arm in 'OC' else n-1 if arm=='Z' else 2


def bound(choices):
    # For a shared target, every convex combination upper-bounds the lesser
    # of the two total gains. Minimize this upper bound over eleven mixtures.
    upper=Counter()
    joint=Counter()
    diff=Counter()
    n=len(choices[0])
    for panels in choices:
        candidates=set(x for row in panels for x in row)|{-1}
        vals={}
        for b in comparators:
            gains=Counter()
            for row in panels:
                o,_,a=row[:3]
                alt=row[arms.index(b)]
                diff[b]+=int(a!=alt)
                gains[a]+=12000 if o==a else 8000
                gains[alt]-=12000 if o==alt else 8000
            vals[b]={c:gains[c]-9*(2-reads(b,n))*n for c in candidates}
            upper[b]+=max(vals[b].values())
        for k in range(11):
            joint[k]+=max(k*vals['O'][c]+(10-k)*vals['P'][c] for c in candidates)
    scale=len(choices)*n*8
    return dict(rows=len(choices),different=diff,
                ceiling={k:round(v/scale,6) for k,v in upper.items()},
                joint=round(min(joint.values())/(10*scale),6))


def verify():
    diagnostic={}
    for t in meta['datasets']:
        name=t['name']
        frozen=locked['result'][name]
        path=HERE/'panels'/(name+'.json')
        assert frozen['digest']==sha256(path.read_text(encoding='utf8').encode()).hexdigest()
        panel=read(path)
        choices=replay(panel,frozen)
        _,cal,h,test=t['counts']
        assert len(panel['calibration'])==cal and len(choices)==h+test
        diagnostic[name]=dict(dev=bound(choices[:h]),test=bound(choices[h:]))
    return diagnostic


def grade(cases,labels):
    n=len(cases[0])
    out={}
    for k,a in enumerate(arms):
        acc,gain,loss=0,0,0
        for row,y in zip(cases,labels,strict=True):
            for p in row:
                acc+=p[k]==y
                gain+=p[k]==y!=p[0]
                loss+=p[k]!=y==p[0]
        den=len(labels)*n
        u=(gain*1000-loss*1500)/den-reads(a,n)*1.125
        out[a]=dict(accuracy=acc/den,gain=gain/den,loss=loss/den,utility=u)
    return out


def results(diagnostic):
    targets=read('targets.json')
    levels={}
    risk={}
    for t in meta['datasets']:
        name=t['name']
        h=t['counts'][2]
        cases=locked['result'][name]['choices'][h:]
        y=targets[name]
        assert len(y)==len(cases) and all(0<=k<t['classes'] for k in y)
        row=grade(cases,y)
        levels[name]=row
        risk[name]=[]
        for view in range(len(t['dims'])):
            single=grade([[p[view]] for p in cases],y)
            risk[name].append({a:single['A']['utility']-single[a]['utility'] for a in 'OP'})
        d=diagnostic[name]['test']
        for k in comparators:
            assert row['A']['utility']-row[k]['utility']<d['ceiling'][k]+1e-5
        assert min(row['A']['utility']-row[k]['utility'] for k in 'OP')<d['joint']+1e-5
    assert len(levels)==8
    metrics={a:{k:mean(t[a][k] for t in levels.values()) for k in ('accuracy','gain','loss','utility')} for a in arms}
    effects={}
    for a in comparators:
        ds=[t['A']['utility']-t[a]['utility'] for t in levels.values()]
        w=sum(x>10+1e-9 for x in ds)
        effects[a]=dict(mean=mean(ds),median=median(ds),interval=[min(ds),max(ds)],
                        over=w,negative=sum(x< -1e-9 for x in ds),
                        sign=sum(comb(8,i) for i in range(w,9))/256)
    primary=all(effects[k]['over']==8 for k in 'OP')
    passed=[]
    if primary:
        for k in comparators[2:]:
            if effects[k]['over']!=8:
                break
            passed.append(k)
    safe=all(min(v.values())>=-10 for group in risk.values() for v in group)
    return dict(levels=levels,metrics=metrics,effects=effects,risk=risk,primary=primary,secondary=passed,safe=safe)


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
    compare('opportunity.json',diagnostic,flag=='--blind')
    print('Verified pre-scoring joint bounds', {k:[v[t]['joint'] for t in ('dev','test')] for k,v in diagnostic.items()})
    if flag in ('--write','--check'):
        report=results(diagnostic)
        compare('summary.json',report,flag=='--write')
        print('Primary, ordered passes and safety',report['primary'],report['secondary'],report['safe'])
