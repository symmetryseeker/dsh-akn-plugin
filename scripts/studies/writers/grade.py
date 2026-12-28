"""Locked scoring for the two writer settings. Standard library only. Assertions required."""
from fractions import Fraction as F
from hashlib import sha256
from math import comb
from random import Random
from statistics import mean
import gzip
import json
import sys
from prepare import HERE, ROOT, write

ARMS='PTBSGR'
ONLINE='SGR'
COMPARISONS=('new.GB','new.ST','new.GS','new.GR','new.GP','home.GB')


def count(rows, target):
    assert len(rows)==len(target)>0
    out={'n':len(target),'correct':0,'agree':0}
    for a in ARMS[1:]:
        out[a]=[0,0,0]
    for (p,l,t,s,d,e,f),y in zip(rows,target):
        assert max(p,l,t,s,d,e,f,y)<62
        out['correct']+=p==y
        out['agree']+=p==l
        choices=(t,p if p==l else t,s,p if p==l else s)
        single=(p,p,p) if p==l else (d,e,f)
        for a,pred in zip('TBSGRRR',choices+single):
            out[a][0]+=p!=y and pred==y
            out[a][1]+=p==y and pred!=y
            out[a][2]+=p!=pred
    return out


def metrics(cells):
    total=sum(x['n'] for x in cells)
    rate=F(1000,total)
    base=sum(x['correct'] for x in cells)
    q={'Pacc':base*rate/10,'agree':sum(x['agree'] for x in cells)*rate/10,'PV':F(0)}
    for a in ARMS[1:]:
        mult=3 if a=='R' else 1
        w,l,c=[sum(x[a][i] for x in cells)*rate/mult for i in range(3)]
        assert w+l<=c<=1000
        q[a+'acc']=q['Pacc']+(w-l)/10
        q[a+'gain'],q[a+'loss'],q[a+'change']=w,l,c
        q[a+'V']=w-F(3,2)*l-c/100-int(a in ONLINE)
    for pair in ('GB','ST','GS','GR','GP'):
        q[pair]=q[pair[0]+'V']-q[pair[1]+'V']
    return q


def average(rows):
    return {k:mean(x[k] for x in rows) for k in rows[0]}


def tail(k):
    return F(sum(comb(160,i) for i in range(k,161)),2**160)


def estimate(x):
    assert len(x)==160
    above=sum(v>10 for v in x)
    v=list(map(float,x))
    rng=Random(4801)
    boot=sorted(sum(v[rng.randrange(160)] for _ in range(160))/160 for _ in range(20000))
    total=sum(x)
    return dict(mean=total/160,above10=above,positive=sum(n>0 for n in x),
                p=tail(above),interval=[boot[499],boot[19499]],
                deletion=[(total-max(x))/159,(total-min(x))/159])


def correct(results):
    ordered=sorted(COMPARISONS[1:],key=lambda k: results[k]['p'])
    adjusted=F(0)
    for i,key in enumerate(ordered):
        test=results[key]
        adjusted=max(adjusted,min(F(1),test['p']*(len(ordered)-i)))
        test['holm']=adjusted
    for t in results.values():
        t['pass']=t.get('holm',t['p'])<F(1,20) and t['mean']>10 and t['deletion'][0]>0


def tidy(x):
    if isinstance(x,dict):
        return {k:tidy(v) for k,v in x.items()}
    if isinstance(x,list):
        return [tidy(v) for v in x]
    if isinstance(x,(float,F)):
        return float('%.12g'%float(x))
    return x


def run(target,pred,spec):
    cells=[]
    i=j=0
    for sizes in spec['counts']:
        assert len(sizes)==20 and min(sizes)>0
        join=i+sum(sizes[:4])
        end=i+sum(sizes)
        group={'home':[],'new':[]}
        for n in sizes[:4]:
            for tag,labels in [('home',target[i:i+n]),('new',target[join:end])]:
                right=j+7*len(labels)
                triples=list(zip(*(iter(pred[j:right]),)*7,strict=True))
                group[tag].append(count(triples,labels))
                j=right
            i+=n
        assert i==join
        i=end
        cells.append(group)
    assert i==len(target) and j==len(pred)
    assert len(cells)==160
    groups={k:[metrics(g[k]) for g in cells] for k in ('home','new')}
    overall={k:average(v) for k,v in groups.items()}
    nodes={k:[average([metrics([g[k][n]]) for g in cells]) for n in range(4)] for k in groups}
    tests={}
    for name in COMPARISONS:
        setting,key=name.split('.')
        tests[name]=estimate([x[key] for x in groups[setting]])
    correct(tests)
    return cells,tidy(dict(tests=tests,overall=overall,nodes=nodes,groups=groups))


def main():
    read=lambda p:(HERE/p).read_bytes()
    lock=json.loads(read('lock.json'))
    spec=json.loads(read('inputs.json'))
    assert sha256(read('inputs.json')).hexdigest()==lock['inputsSHA256']
    assert sha256(read('exchange.json')).hexdigest()==lock['exchangeSHA256']
    pred=gzip.decompress(read('predictions.gz'))
    assert sha256(pred).hexdigest()==lock['predictionsSHA256']
    assert len(pred)==lock['positions']*7
    release='--release' in sys.argv
    target=(ROOT/'target.bin').read_bytes() if release else gzip.decompress(read('target.gz'))
    assert sha256(target).hexdigest()==spec['targetSHA256']
    cells,summary=run(target,pred,spec)
    if release:
        assert all(not (HERE/f).exists() for f in ['target.gz','cells.json','results.json'])
        (HERE/'target.gz').write_bytes(gzip.compress(target,mtime=0))
        (HERE/'cells.json').write_text(json.dumps(cells,separators=(',',':'))+'\n',encoding='utf8',newline='\n')
        write(HERE/'results.json',summary)
    else:
        assert cells==json.loads(read('cells.json'))
        assert summary==json.loads(read('results.json'))
    for k,v in summary['tests'].items():
        print(k,v)
    for k,v in summary['overall'].items():
        print(k,v)


if __name__=='__main__':
    main()
