"""The experimental unit is the problem instance. Drafts only describe mechanisms."""
import json
import sys
from collections import Counter
from math import sqrt
from statistics import mean, stdev
from dataset import HERE, MODELS, ARMS, read
from audit import audit

sys.path.insert(0,str(HERE.parent))
from vote_replay import student_p


def inference(d):
    assert len(d)==160
    mu,se = mean(d),stdev(d)/sqrt(len(d))
    left,right = 0,10
    for _ in range(60):
        mid = (left+right)/2
        if student_p(mid,159)>.025:
            left = mid
        else:
            right = mid
    p = student_p((mu-1)/se,159) if se else None
    return dict(ci95=[round(mu+sign*right*se,8) for sign in [-1,1]] if se else None,
                p=float(f'{p:.10g}') if se else None,
                adjustedP=float(f'{min(1,p*5):.10g}') if se else None,passed=bool(se and p<.01))


def oracle(tree,labels):
    # For each leaf, return only the incumbent with the lowest forecast on
    # the path. A later, worse forecast cannot be returned using hindsight.
    best = [None]*128
    for i in range(1,128):
        if tree[i] is None:
            continue
        parent = best[i//2]
        best[i] = i if parent is None or tree[i][0]<tree[parent][0] else parent
    return min(labels[best[i]] for i in range(1,128) if tree[i] and (i>=64 or tree[2*i] is None))


def outcomes(item,paths,actual):
    leader = actual[0][paths[0][4]['best']]
    rows = []
    for tree,group,t in zip(item['trees'],paths,actual,strict=True):
        assert len(t)==128 and all((x is None and v is None) or
            (type(x)==int and x>0 and v) for x,v in zip(t,tree))
        costs = {a:t[j['best']] for a,j in zip('DPFAG',group,strict=True)}
        costs.update(B=leader,I=t[1])
        bound = oracle(tree,t)
        assert bound<=min(costs[k] for k in 'DPFA')
        d,p = group[:2]
        split = next((i for i,(x,y) in enumerate(zip(d['path'],p['path'])) if x!=y),None)
        if split is None:
            assert d['path']==p['path'] and costs['D']==costs['P']
        def state(path):
            return int('1'+path,2)
        immediate = None
        if split is not None:
            first,second = [t[state(g['path'][:split+1])] for g in [d,p]]
            immediate = 'faster' if first<second else 'slower' if first>second else 'equal'
        rows.append(dict(costs=costs,bound=bound,novel=tree[d['best']][1],plans=group+[paths[0][4]],
                         split=split,immediate=immediate,
                         original=d['best']==1,rollback=d['best']!=state(d['path'])))
    return rows


def contrast(groups,a,run=False):
    def gain(row,key):
        base = row['costs'][a]
        selected = row['bound'] if key=='bound' else row['costs']['D']
        return 100*(base-selected)/base
    d = [mean(gain(row,'D') for row in g) for g in groups]
    caps = [mean(gain(row,'bound') for row in g) for g in groups]
    all_d = [gain(row,'D') for g in groups for row in g]
    out = dict(mean=round(mean(d),8),ceiling=round(mean(caps),8),
               faster=sum(v>0 for v in d),slower=sum(v<0 for v in d),tied=d.count(0),
               fasterNodes=sum(v>0 for v in all_d),slowerNodes=sum(v<0 for v in all_d),
               tiedNodes=all_d.count(0))
    if run:
        out.update(inference(d))
    return out


def describe(groups,run=False):
    rows = [row for g in groups for row in g]
    counts = {a:{k:sum(h['plans'][i][k] for h in rows) for k in ['checks','reads','peers']}
              for i,a in enumerate('DPFAGB')}
    return dict(n=len(groups),receivers=len(rows),
                contrasts={a:contrast(groups,a,run and a!='I') for a in ARMS[1:]},
                meanTime={a:round(mean(row['costs'][a] for row in rows),6) for a in ARMS},
                resources=counts,novel=sum(row['novel'] for row in rows),
                initial=sum(row['original'] for row in rows),rollback=sum(row['rollback'] for row in rows),
                firstDivergence=[sum(h['split']==k for h in rows) for k in range(6)],
                immediate=dict(Counter(h['immediate'] for h in rows if h['immediate'])),
                changedReturn=sum(h['plans'][0]['best']!=h['plans'][1]['best'] for h in rows))


def report():
    history,forest,choices = audit()
    actual = read(HERE/'actual.json')
    data = {h['name']:outcomes(h,c,t) for h,c,t in zip(forest,choices,actual,strict=True)}
    groups = list(data.values())
    overall = describe(groups,True)
    counts = dict(historyChecks=sum(h['checks'] for h in history),
                  matchedPositions=sum(len(h['cards']) for h in history),
                  byStep=[sum(g[0]['step']==k for h in history for g in h['cards']) for k in range(6)],
                  drafts=sum(row is not None for h in forest for tree in h['trees'] for row in tree))
    counts['fixedMatchesEstimate'] = sum(g[2]['path']==g[3]['path'] for row in choices for g in row)
    counts['secondMoves'] = {a:sum(g[i]['path'].count('1') for row in choices for g in row)
                             for i,a in enumerate('DPFAG')}
    return dict(passed=sum(v.get('passed',False) for v in overall['contrasts'].values()),counts=counts,
                overall=overall,
                families={s:describe([v for k,v in data.items() if k.startswith(s+'/')]) for s in ['dmu','ta']},
                byReceiver={m:describe([[g[i]] for g in groups]) for i,m in enumerate(MODELS)})


if __name__=='__main__':
    result = report()
    output = json.dumps(result,indent=2,allow_nan=False)+'\n'
    path = HERE/'summary.json'
    if '--check' in sys.argv:
        assert path.read_text()==output
    else:
        path.write_text(output,newline='\n')
    for a,c in result['overall']['contrasts'].items():
        print(a,c)
    print('Passed',result['passed'],'of five registered comparisons')
