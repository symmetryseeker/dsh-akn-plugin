"""All intervals and tests use instances, never individual schedules, as units."""
import csv
import json
import sys
from math import sqrt
from statistics import mean,stdev
from project import TEST, HERE, ARMS, MODELS

sys.path.insert(0,str(HERE.parent))
from vote_replay import student_p


def validate():
    with (HERE/'windows.csv').open(newline='') as f:
        lines = list(csv.DictReader(f))
    leader = json.loads((HERE/'lock.json').read_bytes())['leader']
    assert len(lines)==2560
    groups = {}
    for offset in range(0,len(lines),16):
        group = lines[offset:offset+16]
        name = group[0]['case']
        assert name not in groups
        parsed,known = [],{}
        for i,row in enumerate(group):
            assert row.pop('case')==name
            c = {k:int(v) for k,v in row.items()}
            r,q = divmod(i,4)
            assert r==c['receiver'] and q==c['rotation']
            assert c['jobs']>0 and c['machines']>0
            for a in ARMS:
                j = c[a+'id']
                assert 0<=j<16 and c[a]>0 and known.setdefault(j,c[a])==c[a]
            assert c['Pid']//4==r and c['Bid']//4==leader
            assert c['Mid']%4==(q+c['Mid']//4)%4
            for k in ('Did','Nid','Fid'):
                assert (c[k]%4-q)%4 in ((0,1) if c[k]//4==r else (2,3))
            if c['Did']//4==r:
                assert c['Did']==c['Nid']
            parsed.append(c)
        for k in ['jobs','machines','Bid']:
            assert len({c[k] for c in parsed})==1
        for r in range(4):
            assert len({c['Pid'] for c in parsed[4*r:4*r+4]})==1
        groups[name] = parsed
    assert set(groups)=={f'{s}/{s}{i:02}.txt' for s in TEST for i in range(1,81)}
    return groups


def contrast(groups,arm,test=False):
    def reduction(row):
        return 100*(row[arm]-row['D'])/row[arm]
    d = [mean(map(reduction,rows)) for rows in groups]
    all_rows = sum(groups,[])
    n = len(d)
    mu = mean(d)
    r = dict(reductionPct=round(mu,8),faster=sum(v>0 for v in d),slower=sum(v<0 for v in d),tied=d.count(0),
             fasterWindows=sum(c['D']<c[arm] for c in all_rows),slowerWindows=sum(c['D']>c[arm] for c in all_rows),
             changed=sum(c['Did']!=c[arm+'id'] for c in all_rows))
    if test:
        se = stdev(d)/sqrt(n)
        lo,hi = 0,10
        for _ in range(55):
            mid = (lo+hi)/2
            if student_p(mid,n-1)>.025:
                lo = mid
            else:
                hi = mid
        p = student_p((mu-1)/se,n-1) if se else None
        def precision(v):
            return float(f'{v:.9g}') if v is not None else None
        r['test'] = dict(n=n,margin=1,ci95=[round(mu+s*hi*se,8) for s in (-1,1)] if se else None,
                         p=precision(p),adjustedP=precision(min(1,p*7)) if se else None,
                         passed=p is not None and p<.05/7)
    return r


def summarize(groups,tests=''):
    rows = sum(groups,[])
    return dict(instances=len(groups),windows=len(rows),peer=sum(c['Did']//4!=c['receiver'] for c in rows),
                makespan={k:round(mean(c[k] for c in rows),6) for k in ARMS},
                pairs={a:contrast(groups,a,a in tests) for a in ARMS[1:]})


def report():
    data = validate()
    groups = list(data.values())
    network = summarize(groups,ARMS[1:])
    families = {s:summarize([v for k,v in data.items() if k.startswith(s+'/')],'P') for s in TEST}
    by_receiver = {name:summarize([v[4*r:4*r+4] for v in groups]) for r,name in enumerate(MODELS)}
    tests = [x['test'] for x in network['pairs'].values()]+[f['pairs']['P']['test'] for f in families.values()]
    ops = sum(v[0]['jobs']*v[0]['machines'] for v in groups)
    return dict(passed=sum(x['passed'] for x in tests),comparisons=len(tests),
                resources=dict(operations=ops,orders=len(groups)*16,operationsInOrders=ops*16,
                               logicalOffersPerArm=len(groups)*64,logicalOperationsPerArm=ops*64),
                network=network,families=families,receivers=by_receiver)


if __name__=='__main__':
    results = report()
    output = json.dumps(results,indent=2,allow_nan=False)+'\n'
    path = HERE/'summary.json'
    if '--check' in sys.argv:
        assert output==path.read_text()
    else:
        path.write_text(output,newline='\n')
    for name,row in [('overall',results['network']),*results['families'].items()]:
        for a,c in row['pairs'].items():
            if 'test' in c:
                t = c['test']
                print(name,a,c['reductionPct'],t['ci95'],t['adjustedP'],t['passed'])
    print(results['passed'],'of',results['comparisons'])
