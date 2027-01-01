"""Use one paired observation per instance, regardless of the number of paths."""
import json
import sys
from collections import Counter
from fractions import Fraction
from math import sqrt
from statistics import mean, stdev

from base import ARMS, HERE, MODELS, NODES, paths, read
from audit import audit
sys.path.insert(0,str(HERE.parent))
from vote_replay import student_p


def infer(d):
    assert len(d)==160
    diffs = [float(x) for x in d]
    mu,se = mean(diffs),stdev(diffs)/sqrt(160)
    lo,hi = 0,10
    for _ in range(55):
        mid = (lo+hi)/2
        if student_p(mid,159)>.025:
            lo = mid
        else:
            hi = mid
    p = student_p((mu-1)/se,159) if se else None
    return dict(ci95=[round(mu+s*hi*se,8) for s in (-1,1)] if se else None,
                p=float(f'{p:.10g}') if se else None,
                adjustedP=float(f'{min(1,p*7):.10g}') if se else None,passed=bool(se and p<.05/7))


def percentage(value,base):
    return Fraction(100*(base-value),base)


def avg(values):
    return round(float(mean(values)),8)


def resource(states,seq,result):
    selected = [states[i] for i in seq]
    steps = [s[3] for s in selected]
    return dict(attempts=len(seq),checks=sum(s!=0 for s in steps),idle=steps.count(0),
                cycles=steps.count(-1),candidates=sum(s[4] for s in selected),
                machineChanges=sum(s[5] for s in selected if s[3]==1),
                returnedAt=seq.index(result)+1 if result else 0)


def evaluate(tree,decisions,truth):
    _,results,walked = paths(tree['states'])
    values = truth['costs']
    assert len(values)==28 and len(truth['initial'])==4
    assert all(type(x)==int and x>0 for x in values+truth['initial'])
    known = {0:truth['initial'][0]}
    for k,cost in zip(results,values,strict=True):
        assert known.setdefault(k,cost)==cost
    cap = min(values[:27])
    pure = min(values[k] for k in (0,13,26))
    assert cap<=pure
    group = []
    for r,record in enumerate(decisions):
        indices = dict(zip(ARMS,record['indices'],strict=True))
        costs = {a:values[j] for a,j in indices.items()}
        assert cap<=costs['D']
        stats = {a:resource(tree['states'],walked[j],results[j]) for a,j in indices.items()}
        group.append(dict(indices=indices,costs=costs,stats=stats,cap=cap,pure=pure,
                          start=truth['initial'][0],own=truth['initial'][r],
                          peer=sum(rank%4!=0 for rank in record['mixed'])))
    return group


def contrast(groups,arm,run):
    def effect(row,label):
        value = row['costs']['D'] if label=='D' else row[label]
        return percentage(value,row['costs'][arm])
    def reduced(label):
        return [mean(effect(row,label) for row in group) for group in groups]
    d = reduced('D')
    caps = reduced('cap')
    single = reduced('pure')
    raw = [effect(row,'D') for g in groups for row in g]
    s = dict(mean=avg(d),ceiling=avg(caps),pureCeiling=avg(single),
             combinationRoom=avg(a-b for a,b in zip(caps,single)),excluded=mean(caps)<=1,
             faster=sum(x>0 for x in d),slower=sum(x<0 for x in d),tied=d.count(0),
             fasterNodes=sum(x>0 for x in raw),slowerNodes=sum(x<0 for x in raw),tiedNodes=raw.count(0),
             differentScripts=sum(h['indices']['D']!=h['indices'][arm] for g in groups for h in g))
    if run:
        s.update(infer(d))
    return s


def summary(groups,run=False):
    rows = [h for g in groups for h in g]
    def usage(a):
        stats = [h['stats'][a] for h in rows]
        totals = {k:sum(h[k] for h in stats) for k in stats[0] if k!='returnedAt'}
        totals['returnedAt'] = [sum(h['returnedAt']==i for h in stats) for i in range(19)]
        totals['evidence'] = len(rows)*dict(D=12,P=12,C=12,F=82).get(a,0)
        totals['peers'] = sum(h['peer'] for h in rows) if a in 'DC' else (len(rows)*61 if a=='F' else 0)
        return totals
    scripts = [''.join('AIR'[j] for j in (k//9,k//3%3,k%3)) for k in range(27)]+['greedy']
    return dict(instances=len(groups),receivers=len(rows),
                comparisons={a:contrast(groups,a,run) for a in ARMS[1:]},
                fromSharedStart={a:avg(percentage(h['costs'][a],h['start']) for h in rows) for a in ARMS},
                ownInitialVersusShared=avg(percentage(h['own'],h['start']) for h in rows),
                usage={a:usage(a) for a in ARMS},
                scripts={a:dict(Counter(scripts[h['indices'][a]] for h in rows)) for a in 'DPFC'},
                mixedOptimal=sum(h['cap']<h['pure'] for h in rows))


def report():
    forest,decisions = audit()
    truth = read(HERE/'actual.json')
    groups = [evaluate(*z) for z in zip(forest,decisions,truth['rows'],strict=True)]
    overall = summary(groups,True)
    return dict(passed=sum(s['passed'] for s in overall['comparisons'].values()),
                history=truth['history'],overall=overall,
                families={s:summary([g for g,h in zip(groups,forest) if h['task'].startswith(s+'/')])
                          for s in ['dmu','ta']},
                byReceiver={m:summary([[g[i]] for g in groups]) for i,m in enumerate(MODELS)})


if __name__=='__main__':
    result = report()
    output = json.dumps(result,indent=2,allow_nan=False)+'\n'
    path = HERE/'summary.json'
    if '--check' in sys.argv:
        assert path.read_text()==output
    else:
        path.write_text(output,newline='\n')
    for a,t in result['overall']['comparisons'].items():
        print(a,t['mean'],t['ci95'],t['adjustedP'],t['pureCeiling'],t['ceiling'],t['passed'])
    print('Passed',result['passed'],'of seven comparisons')
