"""Paired size-cell inference and two unattainable upper bounds."""
import json
import sys
from math import sqrt
from statistics import mean, stdev
from inputs import HERE, ARMS, MODELS, SIZES
from audit import NODES, OPTIONS, locked, read, choose

sys.path.insert(0,str(HERE.parent))
from vote_replay import student_p


def inference(cells):
    assert len(cells)==36
    mu = mean(cells)
    se = stdev(cells)/6
    lo,hi = 0,10
    for _ in range(55):
        mid = (lo+hi)/2
        if student_p(mid,35)>.025:
            lo = mid
        else:
            hi = mid
    p = student_p((mu-1)/se,35) if se else None
    return dict(mean=round(mu,8), ci95=[round(mu+s*hi*se,8) for s in (-1,1)] if se else None,
                p=float(f'{p:.10g}') if se else None,
                adjustedP=float(f'{min(1,p*5):.10g}') if se else None,
                passed=bool(se and p<.01), fasterCells=sum(x>0 for x in cells),
                slowerCells=sum(x<0 for x in cells))


def gain(a,b):
    return 100*(b-a)/b


def calculate():
    choices = locked(HERE,'choices')
    truth = read(HERE/'verified.json')
    lock = read(HERE/'lock.json')
    rows = []
    for c,actual in zip(choices,truth['actual'],strict=True):
        n,m = [k//10 for k in c['features'][:2]]
        assert len(actual)==16 and all(type(x)==int and x>0 for x in actual)
        for r in NODES:
            ids = c['rows'][4*r:4*r+4]
            value = {a:[actual[row[i]] for row in ids] for i,a in enumerate(ARMS)}
            # Even an omniscient allocator must respect the four-offer forecast rule.
            pool = [[gain(actual[choose(c['forecast'],r,q,s)],value['M'][q])
                     for q in NODES] for s in OPTIONS[r]]
            cap = max(map(mean,pool))
            loose = mean(map(max,zip(*pool)))
            assert loose+1e-10>=cap>=0
            context = c['context'][r]
            assignments = dict(D=context,M='0123',F=lock['fixed'][r],S=c['size'][r],
                               B=str(lock['leader'])*4,P=str(r)*4)
            rows.append(dict(name=c['name'],shape=(n,m),receiver=r,ids=ids,value=value,
                             assignments=assignments,cap=cap,loose=loose))
    return rows,truth['width']


def summarize(rows):
    def avg(a):
        return round(mean(a),8)
    pair = {}
    for i,a in enumerate(ARMS[1:],1):
        deltas = [[gain(d,b) for d,b in zip(h['value']['D'],h['value'][a])] for h in rows]
        if a=='M':
            assert all(mean(delta)<=row['cap']+1e-10 for row,delta in zip(rows,deltas))
        spread = [v for group in deltas for v in group]
        pair[a] = dict(mean=avg(spread),faster=sum(v>0 for v in spread),slower=sum(v<0 for v in spread),
                       equal=spread.count(0),changed=sum(row[0]!=row[i] for h in rows for row in h['ids']),
                       differentAllocation=sum(h['assignments']['D']!=h['assignments'][a] for h in rows))
    cap = avg(h['cap'] for h in rows)
    return dict(windows=4*len(rows),pairs=pair,
                makespan={a:avg(z for h in rows for z in h['value'][a]) for a in ARMS},
                privateOnly=sum(h['assignments']['D']==h['assignments']['P'] for h in rows),
                menus=len(set(h['assignments']['D'] for h in rows)),
                peerSelected=sum(v[0]//4!=h['receiver'] for h in rows for v in h['ids']),
                peerOffers={a:4*sum(4-h['assignments'][a].count(str(h['receiver'])) for h in rows) for a in ARMS},
                ceiling=cap,perRotationCeiling=avg(h['loose'] for h in rows),
                gap=round(cap-pair['M']['mean'],8))


def report():
    rows,widths = calculate()
    assert len(rows)==3600 and len(widths)==900 and min(widths)>0
    groups = {(n,m):[h for h in rows if h['shape']==(n,m)] for n in SIZES for m in SIZES}
    assert all(len(group)==100 and len({r['name'] for r in group})==25 for group in groups.values())
    tests = {}
    for a in ARMS[1:]:
        def delta(h):
            return mean(gain(d,b) for d,b in zip(h['value']['D'],h['value'][a]))
        tests[a] = inference([mean(map(delta,group)) for group in groups.values()])
    overall = summarize(rows)
    assert all(test['mean']==overall['pairs'][a]['mean'] for a,test in tests.items())
    ops = sum(n*m*25 for n,m in groups)
    hist = locked(HERE,'calibration')
    prior = sum(h['features'][0]*h['features'][1]//100 for h in hist)
    return dict(passed=sum(t['passed'] for t in tests.values()),tests=tests,overall=overall,
                counts=dict(historyOps=prior,testOps=ops,candidates=(242+900)*16,
                            historyPortfolioWindows=242*4*20*4,logicalTestOffersPerArm=len(rows)*16,
                            logicalTestOpPositionsPerArm=ops*64,unitWidths=widths.count(1)),
                receivers={label:summarize([h for h in rows if h['receiver']==r]) for r,label in enumerate(MODELS)},
                cells={f'{n}x{m}':summarize(g) for (n,m),g in groups.items()})


if __name__=='__main__':
    results = report()
    out = json.dumps(results,indent=2,allow_nan=False)+'\n'
    path = HERE/'summary.json'
    if '--check' in sys.argv:
        assert path.read_text()==out
    else:
        path.write_text(out,newline='\n')
    for a,t in results['tests'].items():
        print(a,t)
    print(results['passed'],'of 5 passed')
    print('Upper bounds',results['overall']['ceiling'],results['overall']['perRotationCeiling'])
