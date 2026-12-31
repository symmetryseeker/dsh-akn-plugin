"""Independently test adversarial completions before reading held-out grades."""
import csv
from hashlib import sha256
import io
import json
import math
from pathlib import Path
from statistics import mean, stdev
import sys

HERE = Path(__file__).resolve().parent
SLOTS = range(5)
MODES = 'SJUFQA'


def load(name):
    return json.loads((HERE/name).read_text())


def nearest(words, weights):
    costs = [sum(w*len(x ^ y) for y,w in zip(words,weights)) for x in words]
    return costs.index(min(costs))


def adversarial(words, weights, exact):
    # All outstanding answers can copy a previous rival or toggle one
    # coordinate of the prefix winner. Token -1 represents an unseen word.
    n = len(words)
    j = nearest(words,weights)
    if n == 5:
        return j
    y = words[j]
    if exact and 2*sum(weights[i] for i in range(n) if words[i]==y) < sum(weights):
        return None
    rivals = words[:j] + [y ^ {w} for w in set.union({-1},*words)]
    for x in rivals:
        if nearest(words + [x]*(5-n), weights) != j:
            return None
    return j


def review(tokens, order, weights):
    sets = [set(tokens[i]) for i in order]
    assert all(len(sets[j]) == len(tokens[i]) for j,i in enumerate(order))
    w = [weights[i] for i in order]
    def dice(x,y):
        n = len(x)+len(y)
        return (4000000*len(x & y)+n)//(2*n) if n else 1000000
    scores = [sum(dice(x,y) for y in sets) for x in sets]
    routes = {'S':(order[0],order[:1]), 'J':(order[scores.index(max(scores))],order),
              'U':(order[nearest(sets,[1]*5)],order),'F':(order[nearest(sets,w)],order)}
    for a in 'QA':
        for n in range(1,6):
            j = adversarial(sets[:n],w,a=='Q')
            if j is not None:
                routes[a] = order[j],order[:n]
                break
    assert routes['F'][0] == routes['Q'][0] == routes['A'][0]
    assert len(routes['A'][1]) <= len(routes['Q'][1])
    return routes


def verify():
    lock, data = load('inputs.json'), load('panels.json')
    for name,digest in lock['files'].items():
        assert sha256((HERE/name).read_text(encoding='utf8').encode()).hexdigest() == digest
    for part,groups in data.items():
        assert list(map(len,groups)) == lock['sizes'][part]
    fit = [r for g in data['valid'] for r in g]
    totals = [sum(row[1][i] for row in fit) for i in SLOTS]
    weights = [1+(x+57500)//115000 for x in totals]
    order = sorted(SLOTS,key=lambda i:-totals[i])
    assert load('policy.json') == dict(order=order,weights=weights,totals=totals)
    with (HERE/'choices.csv').open(newline='') as f:
        observed = csv.reader(f)
        assert next(observed) == ['group','item','arm','selected','sequence']
        decisions = {}
        for g,rows in enumerate(data['test']):
            for j,(tokens,_,_) in enumerate(rows):
                decisions[g,j] = review(tokens,order,weights)
                for a,(i,path) in decisions[g,j].items():
                    expected = [str(g),str(j),a,str(i),''.join(map(str,path))]
                    assert next(observed) == expected, expected
        assert next(observed,None) is None and len(decisions) == 355
    return data, decisions, order[0]


def opportunities(groups, anchor):
    rows = [scores for group in groups for _,scores,_ in group]
    def describe(i):
        ds = [(max(r) if i==5 else r[i])-r[anchor] for r in rows]
        return dict(f1=mean(r[anchor]+d for r,d in zip(rows,ds))/10000,
                    higher=sum(x>0 for x in ds),lower=sum(x<0 for x in ds),
                    gain_points=mean(max(d,0) for d in ds)/10000,
                    loss_points=mean(max(-d,0) for d in ds)/10000)
    return [describe(i) for i in range(6)]


def interval(groups, critical=2.26):
    values = [mean(group) for group in groups]
    assert len(values)==354
    center = mean(values)
    half = critical*stdev(values)/math.sqrt(len(values))
    return dict(delta=center,lower=center-half,upper=center+half,micro=mean(x for row in groups for x in row))


def contrast(left, right, efficiency=False, critical=2.26):
    values = []
    gross, costs = [], []
    for a,b in zip(left,right,strict=True):
        group = []
        for (u,n,*_), (v,m,*_) in zip(a,b,strict=True):
            d = u-v
            g = d*(2 if d>=0 else 3)/2000
            c = (n-m)*1.125
            gross.append(g)
            costs.append(c)
            group.append(20*(m-n) if efficiency else g-c)
        values.append(group)
    info = interval(values,critical)
    if not efficiency:
        info.update(improved=sum(x>0 for x in gross),worse=sum(x<0 for x in gross),
                    micro_gross=mean(gross),micro_cost=mean(costs))
    else:
        info['fewer'] = sum(x<0 for x in costs)
    return info


def chain(table, sequence, efficiency=False):
    testing = True
    tests = {}
    for a,minimum in sequence:
        test = contrast(table['A'],table[a],efficiency)
        passed = test['lower']>minimum and test['micro']>0
        test['status'] = ('pass' if passed else 'stop') if testing else 'descriptive'
        testing = testing and passed
        tests[a] = test
    return tests


def grade(data, decisions, anchor):
    groups = data['test']
    output = io.StringIO()
    writer = csv.writer(output,lineterminator='\n')
    writer.writerow(['group','item','arm','score','reads','bytes','source'])
    table = {a:[[] for _ in groups] for a in [*MODES,*SLOTS]}
    for (g,j),routes in decisions.items():
        _,scores,lengths = groups[g][j]
        assert len(scores)==len(lengths)==5 and all(0<=s<=1000000 for s in scores)
        for a,(i,path) in routes.items():
            row = (scores[i], len(path), sum(lengths[q] for q in path), i)
            table[a][g].append(row)
            writer.writerow([g,j,a,*row])
        for i in SLOTS:
            table[i][g].append((scores[i],1,lengths[i],i))
    stats = {}
    for a in MODES:
        rows = table[a]
        scores,reads,volume,source = zip(*(entry for group in rows for entry in group))
        stats[a] = dict(f1=mean(scores)/10000,macro_f1=mean(mean(x[0] for x in g) for g in rows)/10000,
                        reads=sum(reads),rounds=mean(reads),bytes=sum(volume),
                        chosen=[source.count(i) for i in SLOTS],hist=[reads.count(i) for i in range(1,6)])
    quality = chain(table,[('S',10),('J',10),('U',10)])
    efficiency = chain(table,[('F',5),('Q',1)],True)
    risk = [contrast(table['A'],table[i],critical=2.62) for i in SLOTS]
    return output.getvalue(), dict(arms=stats, quality=quality, efficiency=efficiency, risk=risk,
        protected=all(x['lower']>=-10 for x in risk),
        potential={k:opportunities(v,anchor) for k,v in data.items()})


def rounded(x):
    if isinstance(x,dict):
        return {k:rounded(v) for k,v in x.items()}
    if isinstance(x,list):
        return [rounded(v) for v in x]
    return round(x,6) if isinstance(x,float) else x


def emit(name,content):
    path = HERE/name
    if sys.argv[1:] == ['--write']:
        with path.open('x',encoding='ascii',newline='\n') as f:
            f.write(content)
    else:
        assert len(sys.argv)==1 and path.read_text(encoding='ascii')==content, name


if __name__ == '__main__':
    groups, report = grade(*verify())
    result = rounded(report)
    emit('grades.csv',groups)
    emit('summary.json',json.dumps(result,indent=2)+'\n')
    print('Reconstructed 2,130 paths and grades.',result['quality']['S'],result['efficiency'])
