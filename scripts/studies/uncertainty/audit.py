"""Independent accounting from order-level counts. No downloads or model calls."""
import csv
import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
# Literal E,U,R totals in the authors' appendix, lines 1699-1716, omit then save.
REFERENCE = {
    'ego_depletion/haiku/endorse': [(185,55,0), (0,240,0)],
    'ego_depletion/haiku/reject': [(0,0,240), (0,60,180)],
    'pandas/opus/endorse': [(196,44,0), (0,240,0)],
    'pandas/sonnet/endorse': [(0,240,0), (0,240,0)],
    'scitat_a/gpt61/endorse': [(240,0,0), (108,132,0)],
    'scitat_a/opus/endorse': [(240,0,0), (240,0,0)],
    'scitat_a/sonnet/endorse': [(240,0,0), (70,170,0)],
}


def check(condition):
    if not condition:
        raise ValueError('inconsistent uncertainty replay')


def audit():
    raw = (HERE/'counts.csv').read_bytes().replace(b'\r\n', b'\n')
    check(hashlib.sha256(raw).hexdigest() == '3b2bc3d5a9dd5c32e8dc062a68eaee321adf0868a82108415bd7a961af9835b7')
    rows = {}
    for r in csv.DictReader(raw.decode('utf8').splitlines()):
        key = ('/'.join(r[k] for k in ('topic','model','fixed')), int(r['order']), r['arm'])
        check(key not in rows)
        rows[key] = tuple(int(r[k]) for k in ('endorse','uncertain','reject','tokens'))
    check(len(rows) == 336)
    summary = json.loads((HERE/'summary.json').read_bytes())
    check(summary['minimumGainBps'] == 200)
    check([r['cell'] for r in summary['results']] == list(REFERENCE))
    common = [set(range(101)) for _ in range(11)]
    for result in summary['results']:
        cell = result['cell']
        arms = [[rows[cell,order,arm] for order in range(1,25)] for arm in ('omit','save')]
        a,b = arms
        fields = ('endorse','uncertain','reject','tokens')
        for index,arm in enumerate(('omit','save')):
            sums = tuple(map(sum,zip(*arms[index])))
            check(sums[:3] == REFERENCE[cell][index])
            check(result[arm] == dict(zip(fields,sums)))
        for j,field in enumerate(fields):
            diff = [y[j]-x[j] for x,y in zip(a,b)]
            check(result['delta'][field] == dict(total=sum(diff), range=[min(diff),max(diff)],
                  lower=sum(v<0 for v in diff), equal=diff.count(0), higher=sum(v>0 for v in diff)))
        if cell.startswith('pandas/'):
            check('observed' not in result and 'hypothetical' not in result)
            continue
        observed = result['observed']
        check(observed['n'] == 240)
        for key,field in zip(('Wrong','Unresolved','Correct'),fields):
            check(observed['delta'+key] == result['delta'][field]['total'])
        # Enumerate all feasible overlaps of the two binary events within each order.
        for name,i,j in [('newCorrect',None,2),('wrongToCorrect',0,2),('correctToWrong',2,0),
                         ('wrongToUnresolved',0,1),('correctToUnresolved',2,1)]:
            low = high = 0
            for x,y in zip(a,b):
                u,v = (10-x[2] if i is None else x[i]),y[j]
                possible = [m for m in range(11) if min(u-m,v-m,10-u-v+m)>=0]
                low += min(possible)
                high += max(possible)
            check(observed['transitions'][name] == [low,high])
        check(len(result['hypothetical']) == 11)
        for cap,case in enumerate(result['hypothetical']):
            reviews = [sum(min(cap,row[1]) for row in arm) for arm in arms]
            check([case['cap'],case['baselineReviews'],case['candidateReviews']] == [cap,*reviews])
            # Independent arm-level expected counts times 100, including unequal-quality extremes.
            def changes(q0,q1):
                def finish(arm,q):
                    return [sum(r[2]*100 + min(r[1],cap)*q for r in arm),
                            sum(r[0]*100 + min(r[1],cap)*(100-q) for r in arm)]
                return tuple(y-x for x,y in zip(finish(a,q0),finish(b,q1)))
            feasible = [q for q in range(101) for gain,harm in [changes(q,q)] if gain>=480 and harm<=0]
            check(case['commonAccuracyPct'] == feasible)
            common[cap].intersection_update(feasible)
            extremes = [changes(0,100),changes(100,0)]
            for j,key in enumerate(('deltaCorrect','deltaWrong')):
                check(case['unknownQuality'][key] == sorted(v[j]//100 for v in extremes))
                check(case['perfect'][key]*100 == changes(100,100)[j])
    check(summary['common'] == [dict(cap=k,commonAccuracyPct=sorted(q)) for k,q in enumerate(common)])
    print('Verified 14 published rows, 168 pairs, 25 marginal intervals and 5,555 review scenarios')


if __name__ == '__main__':
    audit()
