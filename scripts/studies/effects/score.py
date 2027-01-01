"""Recalculate the six registered descriptive contrasts with one observation per task."""
import csv
import json
import sys
from collections import Counter
from statistics import mean, stdev
from math import sqrt
from join_counts import ARMS, GROUPS, COLUMNS
from project import DOMAINS, HERE, HELD

sys.path.insert(0,str(HERE.parent))
from vote_replay import student_p

CONTROLS = 'DSNPBR'


def validate():
    lock = json.loads((HERE/'lock.json').read_bytes())
    prior = json.loads((HERE.parent/'trajectory'/'summary.json').read_bytes())
    assert lock['source']==json.loads((HERE.parent/'trajectory'/'lock.json').read_bytes())['choices']
    results = {}
    with (HERE/'tasks.csv').open(newline='') as stream:
        reader = csv.DictReader(stream)
        for d,domain in enumerate(DOMAINS):
            rows = []
            for j in range(HELD[d]):
                task = Counter()
                for m in range(3):
                    line = next(reader)
                    assert (line.pop('domain'),int(line.pop('block')),int(line.pop('receiver')))==(domain,j,m)
                    assert list(line)==COLUMNS
                    c = Counter({k:int(v) for k,v in line.items()})
                    assert min(c.values())>=0 and max(c.values())<=96 and sum(c[g] for g in GROUPS)==96
                    for k in GROUPS:
                        assert c[k+'Gain']+c[k+'Loss']<=c[k]
                    for k in ARMS:
                        assert c[k+'Gain']<=96-c['rOK'] and c[k+'Loss']<=c['rOK']
                    for v in ('Gain','Loss'):
                        assert c['local'+v]==c['R'+v]==0
                        assert c['D'+v]==sum(c[g+v] for g in GROUPS)
                        assert c['S'+v]==c['same'+v]
                        assert c['T'+v]==c['S'+v]+c['matched'+v]
                        assert c['N'+v]<=c['D'+v]
                    task.update(c)
                rows.append(task)
            assert len(rows)==HELD[d]
            total = sum(rows,Counter())
            assert [total[g] for g in GROUPS]==lock['counts'][d]
            previous = prior['domains'][domain]['network']
            for key in 'DPRB':
                rate = (total['rOK']+total[key+'Gain']-total[key+'Loss'])*100/(288*len(rows))
                assert abs(rate-previous['successPct'][key])<1e-6
            for v in ('Gain','Loss'):
                assert total['D'+v]==previous['pairs']['R']['gains' if v=='Gain' else 'losses']
                assert total['D'+v]-total['N'+v]==previous['novel'+v]
            results[domain] = rows
        assert next(reader,None) is None
    return results


def value(c,k):
    return c[k+'Gain']-2*c[k+'Loss']


def summarize(rows):
    total = sum(rows,Counter())
    count = len(rows)*288
    arms = {}
    for k in ARMS:
        g,l = total[k+'Gain'],total[k+'Loss']
        arms[k] = dict(gains=g,losses=l,utility100=round(100*value(total,k)/count,7),
                       successPct=round(100*(total['rOK']+g-l)/count,7))
    reasons = {k:dict(windows=total[k],gains=total[k+'Gain'],losses=total[k+'Loss'],
                      value=value(total,k)) for k in GROUPS}
    checks = total['matched']+total['unmatched']
    margin = value(total,'T')-value(total,'S')
    return dict(tasks=len(rows),windows=count,arms=arms,reasons=reasons,checks=checks,
                extraValue=margin,breakEven=round(margin/checks,8) if checks and margin>0 else None)


def analyze():
    groups = validate()
    tasks = sum(groups.values(),[])
    n = len(tasks)
    lo,hi = 0,10
    for _ in range(60):
        mid = (lo+hi)/2
        if student_p(mid,n-1)>.05/12:
            lo = mid
        else:
            hi = mid
    contrasts = {}
    for k in CONTROLS:
        deltas = [100*(value(c,'T')-value(c,k))/288 for c in tasks]
        mu,se = mean(deltas),stdev(deltas)/sqrt(n)
        contrasts[k] = dict(delta100=round(mu,8),positive=sum(x>0 for x in deltas),
            negative=sum(x<0 for x in deltas),equal=deltas.count(0),
            interval=[round(mu+s*hi*se,8) for s in (-1,1)] if se else None)
    return dict(analysis='development replay',critical=round(hi,9),minimum=1,contrasts=contrasts,
                network=summarize(tasks),domains={k:summarize(v) for k,v in groups.items()})


if __name__=='__main__':
    result = analyze()
    text = json.dumps(result,allow_nan=False,indent=2)+'\n'
    path = HERE/'summary.json'
    if '--check' in sys.argv:
        assert path.read_text()==text
    else:
        path.write_text(text,newline='\n')
    for k,c in result['contrasts'].items():
        print('T vs',k,c)
    for k,d in [('overall',result['network']),*result['domains'].items()]:
        print(k,'checks',d['checks'],'margin',d['extraValue'],'breakEven',d['breakEven'])
        print('utilities',[(a,round(v['utility100'],3)) for a,v in d['arms'].items()])
