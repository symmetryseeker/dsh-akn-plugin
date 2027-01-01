"""Recalculate the registered family from aggregate counts without opening archives."""
import csv
import json
import sys
from collections import Counter
from archive import HERE, STATES, LEVELS
from grade import ARMS, PRIMARY

sys.path.insert(0, str(HERE.parent))
from vote_replay import compare


def tally(rows):
    c = sum(rows, Counter())
    return dict(reads=c['reads'], votes=c['votes'], correct={a:c[a] for a in ARMS},
                contrasts={a:dict(changed=c[a+'Diff'], gains=c[a+'Gain'], losses=c[a+'Loss'],
                                  deltaPP=round(10*(c['D']-c[a])/len(rows),6)) for a in PRIMARY})


def analyze():
    lock = json.loads((HERE/'lock.json').read_bytes())
    with (HERE/'batches.csv').open(newline='') as f:
        data = list(csv.DictReader(f))
    assert len(data) == 800
    result = {}
    for i,state in enumerate(STATES):
        rows = []
        for j,r in enumerate(data[400*i:400*i+400]):
            assert r.pop('state')==state and int(r.pop('batch'))==j//4
            assert int(r.pop('level'))==LEVELS[j%4]
            c = Counter({key:int(x) for key,x in r.items()})
            assert min(c.values())>=0 and c['reads']<=10 and c['votes']>=c['reads']
            assert (c['votes']==0) == (c['reads']==0)
            assert all(c[a]<=10 and abs(c[a]-c['C'])<=c['reads'] for a in ARMS)
            for a in PRIMARY:
                g,l,d = (c[a+x] for x in ('Gain','Loss','Diff'))
                assert g+l<=d<=c['reads'] and g-l==c['D']-c[a]
                assert g<=c['D'] and l<=c[a] and d<=10-c['D']+g
            rows.append(c)
        batches = [sum(rows[j:j+4],Counter()) for j in range(0,400,4)]
        assert all(b['reads']==10 for b in batches)
        summary = tally(rows)
        summary['levels'] = {str(level):tally(rows[j::4]) for j,level in enumerate(LEVELS)}
        for a in PRIMARY:
            d = [2.5*(b['D']-b[a]) for b in batches]
            stats = compare(d,.25)
            stats['adjustedP'] = min(1,8*stats['p']) if stats['p'] is not None else None
            stats['passed'] = stats['p'] is not None and stats['p'] < .05/8
            pair = summary['contrasts'][a]
            diag = lock['diagnostics'][state][ARMS[a]]
            assert diag['gainCap']==pair['changed']
            assert diag['activeBatches']==sum(b[a+'Diff']>0 for b in batches)
            assert stats['delta']==pair['deltaPP']
            if stats['passed']:
                assert diag['status']=='open'
            pair['test'] = stats
        result[state] = summary
    passed = sum(x['test']['passed'] for s in result.values() for x in s['contrasts'].values())
    return dict(passed=passed, comparisons=8, states=result)


if __name__ == '__main__':
    summary = analyze()
    data = json.dumps(summary,indent=2,allow_nan=False)+'\n'
    target = HERE/'summary.json'
    if '--check' in sys.argv:
        assert target.read_text()==data
    else:
        target.write_text(data,newline='\n')
    for state,s in summary['states'].items():
        print(state,s['reads'],s['votes'],s['correct'])
        for a,x in s['contrasts'].items():
            t = x['test']
            print(a,x['gains'],x['losses'],t['delta'],t['ci95'],t['adjustedP'],t['passed'])
    print(summary['passed'],'of 8')
