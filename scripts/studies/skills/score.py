"""Primary analysis uses paired problem instances. All hindsight bounds retain
the baseline, a legal three-skill combination and the frozen selection rule."""
import json
import sys
from fractions import Fraction
from statistics import mean, stdev
from math import sqrt
from engine import ARMS, HERE, NODES, read
from audit import audit, menus, selected

sys.path.insert(0,str(HERE.parent))
from vote_replay import student_p


def inference(d):
    assert len(d)==160
    values = list(map(float,d))
    mu,se = mean(values),stdev(values)/sqrt(160)
    lo,hi = 0,10
    for _ in range(56):
        m = (lo+hi)/2
        if student_p(m,159)>.025:
            lo = m
        else:
            hi = m
    p = student_p((mu-1)/se,159) if se else None
    return dict(ci95=[round(mu+sign*se*hi,8) for sign in (-1,1)] if se else None,
                p=float(f'{p:.10g}') if se else None,adjustedP=float(f'{min(1,p*5):.10g}') if se else None,
                passed=bool(se and p<.01))


def avg(xs):
    return round(float(mean(xs)),8)


def gain(x,y):
    return Fraction(100*(y-x),y)


def evaluate(catalog,row,truth):
    assert row['task']==truth['task']
    costs = truth['costs']
    assert costs.keys()==row['offers'].keys() and all(type(x)==int and x>0 for x in costs.values())
    def oracle(ids):
        return min(costs[str(selected(row,m))] for m in menus(ids))
    pooled = oracle(catalog['union'])
    group = []
    for r,window in enumerate(catalog['windows']):
        own = {c['rule'] for c in window['personal']}
        mixed = {c['rule'] for c in window['mixed']}
        source = {c['rule']:c['source'] for c in window['mixed']}
        novelty = mixed-own
        decision = dict(zip(ARMS,row['selected'][r],strict=True))
        proposals = dict(zip(ARMS,row['menus'][r],strict=True))
        realized = {a:costs[str(k)] for a,k in decision.items()}
        bounds = dict(mixed=oracle(mixed),personal=oracle(own),pooled=pooled)
        assert pooled<=bounds['mixed']<=min(realized['D'],realized['F'])
        assert pooled<=bounds['personal']<=realized['P'] and pooled<=realized['H']
        assert len(novelty)==sum(c['source']!=r for c in window['mixed'])
        offered = set(proposals['D']) & novelty
        used = decision['D'] in novelty
        stats = {}
        for a,menu in proposals.items():
            items = [row['offers'][str(j)] for j in menu]
            stats[a] = dict(plans=len(items),checks=sum(1+h['checks'] for h in items),
                            cycles=sum(h['cycles'] for h in items),
                            idle=sum(18-h['checks'] for h in items),
                            changes=sum(h['changes'] for h in items),
                            earlier=sum(h['returned']<18 for h in items))
        group.append(dict(cost=realized,bounds=bounds,stats=stats,new=len(novelty),offered=len(offered),
                          used=used,donor=source[decision['D']] if used else None,
                          fallback=decision['D']==0,
                          distinct=decision['D']!=decision['P'],different=proposals['D']!=proposals['P']))
    return group


def contrast(groups,a,run):
    d = [mean(gain(h['cost']['D'],h['cost'][a]) for h in g) for g in groups]
    coordinates = [gain(h['cost']['D'],h['cost'][a]) for g in groups for h in g]
    bounds = {k:mean(gain(h['bounds'][k],h['cost'][a]) for g in groups for h in g)
              for k in ['mixed','personal','pooled']}
    out = dict(mean=avg(d),faster=sum(v>0 for v in d),slower=sum(v<0 for v in d),same=d.count(0),
               fasterNodes=sum(v>0 for v in coordinates),slowerNodes=sum(v<0 for v in coordinates),
               sameNodes=coordinates.count(0),ceiling={k:round(float(v),8) for k,v in bounds.items()},
               excludesOne=bounds['mixed']<=1)
    if run:
        out.update(inference(d))
    return out


def describe(groups,run=False):
    rows = [h for g in groups for h in g]
    adopted = [h for h in rows if h['used']]
    effects = [gain(h['cost']['D'],h['cost']['P']) for h in adopted]
    fields = ['new','offered','used','fallback','different','distinct']
    return dict(n=len(groups),receivers=len(rows),
                contrasts={a:contrast(groups,a,run) for a in ARMS[1:]},
                counts={k:sum(h[k] for h in rows) for k in fields},
                donors=[sum(h['donor']==r for h in adopted) for r in NODES],
                adoptedVsP=dict(faster=sum(v>0 for v in effects),slower=sum(v<0 for v in effects),
                                same=effects.count(0)),
                resources={a:{k:sum(h['stats'][a][k] for h in rows) for k in rows[0]['stats'][a]} for a in ARMS})


def report():
    cat,cal,choices = audit()
    actual = read(HERE/'actual.json')
    data = {h['task']:evaluate(cat,h,y) for h,y in zip(choices,actual,strict=True)}
    groups = list(data.values())
    overall = describe(groups,True)
    accounting = dict(discoveryRuns=64*324,unique=len(cat['union']),calibrationPlans=sum(len(h['offers']) for h in cal),
                      calibrationChecks=sum(1+x['checks'] for h in cal for x in h['offers'].values()),
                      evaluationPlans=sum(len(h['offers']) for h in choices),pooledTriples=len(menus(cat['union'])))
    return dict(passed=sum(h['passed'] for h in overall['contrasts'].values()),accounting=accounting,
                overall=overall,families={s:describe([g for k,g in data.items() if k.startswith(s+'/')])
                                          for s in ['dmu','ta']},
                receivers=[describe([[g[r]] for g in groups]) for r in NODES])


if __name__=='__main__':
    result = report()
    out = json.dumps(result,indent=2,allow_nan=False)+'\n'
    path = HERE/'summary.json'
    if '--check' in sys.argv:
        assert path.read_text()==out
    else:
        path.write_text(out,newline='\n')
    for a,t in result['overall']['contrasts'].items():
        print(a,t['mean'],t['ci95'],t['adjustedP'],t['ceiling'],t['passed'])
    print(result['passed'],'of five registered tests passed')
