"""Study 49 fixed pool and stream weights. Run with assertions enabled."""
from fractions import Fraction as F
from hashlib import sha256
from statistics import mean
from math import comb
from random import Random
import gzip
import json
import sys
from split import HERE, WORK, write

ARMS='PTSAFD'
TESTS='FTSD'


def read(name):
    return (HERE/name).read_bytes()


def series(name,lock):
    b=gzip.decompress(read(name+'.gz'))
    assert sha256(b).hexdigest()==lock[name]
    return b


def one(triples,targets,choices):
    assert len(triples)==len(targets)>0 and len(choices)==3
    p=[a[0] for a in triples]
    rate=F(1000,len(p))
    stats={}
    for k,idx in zip(ARMS,[0,1,2]+[1+i for i in choices]):
        z=[a[idx] for a in triples]
        win=rate*sum(a!=y==b for a,b,y in zip(p,z,targets))
        loss=rate*sum(a==y!=b for a,b,y in zip(p,z,targets))
        swap=rate*sum(a!=b for a,b in zip(p,z))
        online=int(idx==2)
        stats[k+'V']=win-F(3,2)*loss-swap/100-online
        stats[k+'accuracy']=rate*sum(a==b for a,b in zip(z,targets))/10
        stats[k+'gains']=win
        stats[k+'losses']=loss
        stats[k+'changes']=swap
        stats[k+'peerPct']=F(100*online)
    return stats


def average(rows):
    return {k:mean(x[k] for x in rows) for k in rows[0]}


def assess(xs):
    assert len(xs)==25
    k=sum(x>10 for x in xs)
    rng=Random(4901)
    vals=list(map(float,xs))
    boot=sorted(sum(vals[rng.randrange(25)] for _ in range(25))/25 for _ in range(20000))
    return dict(mean=mean(xs),positive=sum(x>0 for x in xs),above10=k,
                p=F(sum(comb(25,i) for i in range(k,26)),2**25),
                interval=[boot[499],boot[19499]],
                deletion=[(sum(xs)-max(xs))/24,(sum(xs)-min(xs))/24])


def tests(groups):
    out={k:assess([v['AV']-v[k+'V'] for v in groups]) for k in TESTS}
    level=F(0)
    for i,k in enumerate(sorted(TESTS[1:],key=lambda k:out[k]['p'])):
        level=min(1,max(level,out[k]['p']*(3-i)))
        out[k]['holm']=level
    for v in out.values():
        v['pass']=v['mean']>10 and v['deletion'][0]>0 and v.get('holm',v['p'])<F(1,20)
    return out


def format_result(x):
    if isinstance(x,list):
        return [format_result(y) for y in x]
    if isinstance(x,dict):
        return {k:format_result(v) for k,v in x.items()}
    if isinstance(x,(float,F)):
        return float('%.12g'%float(x))
    return x


def evaluate(spec,pred,targets,routes):
    assert len(routes)==1500 and max(routes)<=1 and max(pred)<62 and max(targets)<62
    offsets=[0]
    for n in spec['counts']:
        offsets.append(offsets[-1]+n)
    assert len(targets)==offsets[-1]
    by_receiver,home,new=[],[],[]
    cursor=0
    for i in range(100):
        rows=[]
        start=100+i//4*4
        for j,w in enumerate([i,*range(start,start+4)]):
            q=targets[offsets[w]:offsets[w+1]]
            end=cursor+len(q)*3
            triples=list(zip(*(iter(pred[cursor:end]),)*3,strict=True))
            cursor=end
            u=15*i+3*j
            rows.append(one(triples,q,routes[u:u+3]))
        home.append(rows[0])
        new.extend(rows[1:])
        r=average(rows)
        r['HV']=max(r['TV'],r['SV'])
        by_receiver.append(r)
    assert cursor==len(pred)
    groups=[average(by_receiver[j:j+4]) for j in range(0,100,4)]
    return format_result(dict(tests=tests(groups),overall=average(groups),home=average(home),
        new=average(new),algorithms=[average(by_receiver[j::4]) for j in range(4)],pools=groups))


def main():
    lock=json.loads(read('lock.json'))
    for name in ('inputs.json','exchange.json'):
        assert sha256(read(name)).hexdigest()==lock[name]
    spec=json.loads(read('inputs.json'))
    pred,routes=series('pred',lock),series('routes',lock)
    series('cal',lock)
    release='--release' in sys.argv
    target=(WORK/'labels.bin').read_bytes() if release else gzip.decompress(read('labels.gz'))
    assert sha256(target).hexdigest()==spec['labelsSHA256']
    result=evaluate(spec,pred,target,routes)
    if release:
        assert all(not (HERE/f).exists() for f in ('labels.gz','results.json'))
        (HERE/'labels.gz').write_bytes(gzip.compress(target,mtime=0))
        write(HERE/'results.json',result)
    else:
        assert json.loads(read('results.json'))==result
    for k,t in result['tests'].items():
        print('A-'+k,t)
    for k in ('overall','home','new'):
        print(k, {a:round(v,3) for a,v in result[k].items() if a.endswith(('V','Pct'))})


if __name__=='__main__':
    main()
