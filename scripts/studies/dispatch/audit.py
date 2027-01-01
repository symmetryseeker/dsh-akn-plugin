"""Independent raw-vector replay, forecast check and paired transport accounting."""
from pathlib import Path
from hashlib import sha256
from fractions import Fraction
from statistics import mean,median
from math import comb,floor
import json,sys
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'batched'))
from audit import wire,choose,reconstruct,encode

read=lambda f:json.loads((HERE/f).read_bytes())
modes=['serial','pipeline']


def forecast(size,n,history,arm):
    # Reconstruct the expected length from the product measure on historical
    # row paths. Each packet can combine only groups from different blocks.
    widths=[len(encode([4096]+[0]*(size-1),op)) for op in range(3)]
    stages=[0,3] if arm=='serial' else [1,4,2,5]
    def total(rate):
        empty={}
        bytes_=0
        for offset in range(0,n,64):
            count=min(64,n-offset)
            for stage,action in enumerate(stages):
                freq=rate if rate is not None else sum(action in t for t in history)/len(history)
                if stage==0:
                    freq=1
                none=(1-freq)**count
                k=(offset//64+stage,action//3)
                empty[k]=empty.get(k,1)*none
                bytes_+=freq*count*widths[action%3]+(3+(count+7)//8)*(1-none)
        for q in empty.values():
            bytes_+=84*(1-q)
        return bytes_
    return dict(minimum=total(0),maximum=total(1),milliBytes=floor(total(None)*1000+.5))


def check_task(t,plan,frames):
    p='panels/'+t['name']+'.json'
    assert sha256((HERE/p).read_text(encoding='utf8').encode()).hexdigest()==plan['digest']
    panel=read(p)
    total={k:0 for k in 'EBAHI'}
    error={k:[] for k in modes}
    observations=[]
    for i,r in enumerate(plan['routes']):
        order=sorted([a for a in range(3) if a!=i],key=panel['risk'].__getitem__)
        assert order==r['order']
        paths=[wire(row[i],order,row,sha256()) for row in panel['calibration']]
        e=[x[1][1] for x in paths]
        b=[x[2][1] for x in paths]
        def hits(action,seq=b):
            return sum(action in row for row in seq)
        assert r['exits']==dict(n=len(paths),serialSecond=hits(3,e),prefixSecond=hits(4),
                                firstDetail=hits(2),secondDetail=hits(5))
        amounts=[0,0]
        offset=0
        for limit,s,record in zip([1,4,16,64,256],r['sessions'],frames[i],strict=True):
            n=min(limit,t['sizes'][2]-offset)
            assert n==s['rows'] and s['start']==offset and n>0
            estimates={}
            for m,h in zip(modes,[e,b]):
                f=forecast(t['classes'],n,h,m)
                assert f['minimum']==s[m]['minimum'] and f['maximum']==s[m]['maximum']
                assert abs(f['milliBytes']-s[m]['milliBytes'])<=1
                assert f['maximum']<=65536
                estimates[m]=s[m]['milliBytes']
            pick=min(modes,key=estimates.__getitem__)
            assert pick==s['mode'] and s['reserved']==s[pick]['maximum']
            rows=panel['messages'][offset:offset+n]
            assert record['answers']==[choose(x[i],x[order[0]],x[order[1]]) for x in rows]
            traces=[wire(row[i],order,row,sha256()) for row in rows]
            cost={}
            for j,m in enumerate(modes):
                actual,details=reconstruct(t['name'],s['scope'],i,order,m,[z[j+1] for z in traces],rows)
                assert actual==record[m]
                cost[m]=details['bytes']
                assert s[m]['minimum']<=cost[m]<=s[m]['maximum']
                error[m].append(abs(estimates[m]/1000-cost[m]))
                amounts[j]+=cost[m]
            observations.append(dict(receiver=i,rows=n,serial=cost['serial'],pipeline=cost['pipeline'],
                                     mode=pick,selected=cost[pick],regret=cost[pick]-min(cost.values())))
            total['A']+=cost[pick]
            total['I']+=min(cost.values())
            offset+=n
        assert offset==len(panel['messages'])
        total['E']+=amounts[0]
        total['B']+=amounts[1]
        total['H']+=min(amounts)
    assert len(observations)==15
    return dict(total=total,sessions=observations,mae={k:mean(v) for k,v in error.items()})


def stats(values,margin):
    ordered=sorted(values)
    assert len(ordered)==17
    k=sum(v>margin for v in ordered)
    return dict(mean=float(mean(values)),median=float(median(values)),interval=[float(ordered[4]),float(ordered[12])],
                over=k,loss=sum(v<0 for v in values),worst=float(min(values)),
                tail=sum(comb(17,i) for i in range(k,18))/131072)


def run():
    lock=read('inputs.json')
    for path,pin in lock['files'].items():
        assert sha256((HERE/path).read_text(encoding='utf8').encode()).hexdigest()==pin
    frozen=read('plans.json')
    observed=read('frames.json')
    tasks={t['name']:check_task(t,frozen[t['name']],observed[t['name']]) for t in lock['tasks']}
    effects={}
    for a,b,margin in [('A','E',10),('A','H',1),('A','B',1),('B','E',10),('I','H',1),('I','E',10)]:
        effects[a+b]=stats([1-Fraction(d['total'][a],d['total'][b]) for d in tasks.values()],Fraction(margin,100))
    sessions=[r for d in tasks.values() for r in d['sessions']]
    assert sum(s['rows'] for s in sessions)==15870
    return dict(tasks=tasks,effects=effects,passed=all(effects[k]['over']>=13 for k in ['AE','AH']),
                totals={k:sum(d['total'][k] for d in tasks.values()) for k in 'EBAHI'},
                mae={k:mean(d['mae'][k] for d in tasks.values()) for k in modes},
                choices={m:sum(r['mode']==m for r in sessions) for m in modes},
                wrong=sum(r['regret']>0 for r in sessions),ties=sum(r['serial']==r['pipeline'] for r in sessions))


if __name__=='__main__':
    assert __debug__ and sys.argv[1] in ('--write','--check')
    report=run()
    blob=json.dumps(report,indent=2,sort_keys=True)+'\n'
    dest=HERE/'summary.json'
    if sys.argv[1]=='--write':
        with dest.open('x',encoding='utf8',newline='\n') as f:
            f.write(blob)
    assert dest.read_text(encoding='utf8')==blob
    print('Verified calibration, decisions, costs, main gate',report['passed'])
