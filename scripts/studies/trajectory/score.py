"""Recompute the seven preregistered comparisons from anonymous task totals."""
import csv
import json
import sys
from collections import Counter
from archive import HERE, DOMAINS, MODELS, FIELDS, HELD, SIZES
from grade import BASE, COLUMNS

sys.path.insert(0,str(HERE.parent))
from vote_replay import compare


def rate(n,d):
    return round(n*100/d,7)


def check(data, lock):
    assert len(data)==sum(HELD)*3
    groups, selected, novel = [], [0]*3, [0]*3
    for d,n in enumerate(HELD):
        groups.append([])
        priors = lock['history'][d]
        for m,p in enumerate(priors):
            assert p['domain']==d and p['source']==m
            assert 0<=p['wins']<=p['attempts']==4*(SIZES[d]//4)
        best = max(range(3),key=lambda m:priors[m]['wins'])
        for j in range(n):
            directions = []
            for m in range(3):
                row = data.pop(0)
                assert (row.pop('domain'),int(row.pop('block')),int(row.pop('receiver')))==(DOMAINS[d],j,m)
                assert list(row)==COLUMNS
                c = Counter({key:int(value) for key,value in row.items()})
                assert min(c.values())>=0 and max(c.values())<=96 and c['runsOK']<=4
                assert c['P'] in (0,96) and c['B'] in (0,96)
                if c['runsOK']==0:
                    assert c['P']==c['R']==0
                if c['runsOK']==4:
                    assert c['P']==c['R']==96
                for a in BASE:
                    g,l = c[a+'Gain'],c[a+'Loss']
                    assert g-l==c['D']-c[a] and g<=min(c['D'],96-c[a]) and l<=min(c[a],96-c['D'])
                assert c['novel']<=c['peer'] and c['novelGain']<=c['RGain'] and c['novelLoss']<=c['RLoss']
                k = c['novelGain']+c['novelLoss']
                assert k<=c['novel'] and c['RGain']+c['RLoss']-k<=c['peer']-c['novel']
                selected[m] += c['peer']
                novel[m] += c['novel']
                directions.append(c)
            assert all(c['B']==directions[best]['P'] for c in directions)
            groups[-1].append(directions)
    assert selected==lock['peers'] and novel==lock['novel'] and lock['totals']==HELD
    return groups


def summarize(tasks,receiver=None,tests=''):
    n = len(tasks)
    subset = [rows if receiver is None else [rows[receiver]] for rows in tasks]
    k = len(subset[0])
    counts = [sum(rows,Counter()) for rows in subset]
    total = sum(counts,Counter())
    denom = 96*k
    windows = n*denom
    pairs = {}
    for a in BASE:
        delta = [100*(c['D']-c[a])/denom for c in counts]
        pair = dict(gains=total[a+'Gain'],losses=total[a+'Loss'],deltaPP=rate(total['D']-total[a],windows))
        if a in tests:
            t = compare(delta,1)
            t['adjustedP'] = min(1,7*t['p']) if t['p'] is not None else None
            t['passed'] = t['p'] is not None and t['p']<.05/7
            assert abs(t['delta']-pair['deltaPP'])<1e-6
            pair['test'] = t
        pairs[a] = pair
    return dict(tasks=n,windows=windows,singlePct=rate(total['runsOK'],4*n*k),
        allFourPct=rate(sum(c['runsOK']==4 for rows in subset for c in rows),n*k),
        successPct={a:rate(total[a],windows) for a in 'D'+BASE},pairs=pairs,
        peer=total['peer'],novel=total['novel'],novelGain=total['novelGain'],novelLoss=total['novelLoss'])


def costs(raw,lock):
    # Each local run occurs in 48/96 mixed panels. Each peer run occurs in 24/96.
    out = {}
    for m,name in enumerate(MODELS):
        totals = {a:Counter() for a in 'DPB'}
        for d,domain in enumerate(DOMAINS):
            best = max(range(3),key=lambda z:lock['history'][d][z]['wins'])
            for source,values in enumerate(raw[domain]):
                assert list(values)==FIELDS and min(values.values())>=0
                for field,value in values.items():
                    totals['D'][field] += (2 if m==source else 1)*value
                    totals['P'][field] += 4*value*int(m==source)
                    totals['B'][field] += 4*value*int(best==source)
        out[name] = {a:{f:round(values[f]/(4*sum(HELD)),4) for f in FIELDS} for a,values in totals.items()}
    return out


def analyze():
    lock = json.loads((HERE/'lock.json').read_bytes())
    raw = json.loads((HERE/'resources.json').read_bytes())
    with (HERE/'tasks.csv').open(newline='') as f:
        groups = check(list(csv.DictReader(f)),lock)
    tasks = sum(groups,[])
    network = summarize(tasks,tests=BASE)
    receivers = {s:summarize(tasks,m,'P') for m,s in enumerate(MODELS)}
    tests = [p['test'] for p in network['pairs'].values()]+[r['pairs']['P']['test'] for r in receivers.values()]
    domains = {domain:dict(network=summarize(rows),receivers={s:summarize(rows,m) for m,s in enumerate(MODELS)})
               for domain,rows in zip(DOMAINS,groups)}
    return dict(passed=sum(t['passed'] for t in tests),comparisons=len(tests),
                network=network,receivers=receivers,domains=domains,perTask=costs(raw,lock))


if __name__=='__main__':
    results = analyze()
    data = json.dumps(results,allow_nan=False,indent=2)+'\n'
    path = HERE/'summary.json'
    if '--check' in sys.argv:
        assert data==path.read_text()
    else:
        path.write_text(data,newline='\n')
    for name,entry in [('network',results['network']),*results['receivers'].items()]:
        print(name,entry['successPct'])
        for a,pair in entry['pairs'].items():
            if 'test' in pair:
                t = pair['test']
                print(a,pair['gains'],pair['losses'],t['delta'],t['ci95'],t['adjustedP'],t['passed'])
    print(results['passed'],'of',results['comparisons'])
