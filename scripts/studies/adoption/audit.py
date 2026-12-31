"""Recompute frozen answers via a Cholesky fit before using evaluation grades."""
from collections import Counter
import csv
from hashlib import sha256
import io
import json
from math import floor, fsum, sqrt
from pathlib import Path
from statistics import mean, stdev
import sys

HERE = Path(__file__).resolve().parent
SLOTS = range(5)
ARMS = 'SZCJMFLA'
VIEWS = ['raw','dialect']


def load(name):
    return json.loads((HERE/name).read_text())


def quant(x):
    return floor(1000*x+.5)


def reward(delta):
    return delta*(2 if delta>=0 else 3)/2000


def fit(rows,n):
    # Rebuild the ridge normal equations with accurate sums. Factor L L^T.
    l = [[0.]*n for _ in range(n)]
    y, b = [0.]*n, [0.]*n
    for i in range(n):
        for j in range(i+1):
            v = (4 if i==j else 0)+fsum(x[i]*x[j]/count for x,_,count in rows)
            v -= fsum(l[i][a]*l[j][a] for a in range(j))
            l[i][j] = sqrt(v) if i==j else v/l[j][j]
        target = fsum(x[i]*u/count for x,u,count in rows)
        y[i] = (target-fsum(l[i][j]*y[j] for j in range(i)))/l[i][i]
    for i in reversed(range(n)):
        b[i] = (y[i]-fsum(l[j][i]*b[j] for j in range(i+1,n)))/l[i][i]
    return b


def evidence(answers,order,w):
    tokens = [set(r['words']) for r in answers]
    def dice(x,y):
        n = len(x)+len(y)
        return (4000000*len(x&y)+n)//(2*n) if n else 1000000
    ds = [[dice(x,y) for y in tokens] for x in tokens]
    strength = [sum(a*b for a,b in zip(line,w,strict=True)) for line in ds]
    s = order[0]
    c = max(order,key=lambda i:strength[i])
    j = max(order,key=lambda i:sum(ds[i]))
    m = min(order,key=lambda i:sum(w[k]*len(tokens[i]^tokens[k]) for k in SLOTS))
    def near(i):
        return sum(ds[i][k]>=500000 for k in SLOTS if k not in (s,c))
    def ok(i):
        r = answers[i]
        return r['unknown'] or (r['span'] and not r['echo'])
    fixed = c if ok(c) and (not ok(s) or near(c)>near(s)) else s
    x = [1,(strength[c]-strength[s])/(1000000*sum(w)),ds[s][c]/1000000,
         (near(c)-near(s))/3,(w[c]-w[s])/1000]
    for i in (c,s):
        r = answers[i]
        assert 0 <= r['supported'] <= len(tokens[i])
        assert not r['span'] or r['supported']==len(tokens[i])>0
        x.extend([int(r['span']),int(r['echo']),int(r['unknown']),int(not tokens[i]),
                  min(1,len(r['words'])/20),r['supported']/max(1,len(tokens[i]))])
    return [s,s,c,j,m,fixed],x


def verify():
    lock, data = load('inputs.json'),load('panels.json')
    for name,digest in lock['files'].items():
        assert sha256((HERE/name).read_text(encoding='utf8').encode()).hexdigest()==digest
    for name,blocks in data.items():
        assert list(map(len,blocks))==lock['sizes']['test' if name in VIEWS else name]
    ranks = [r for g in data['rank'] for r in g]
    totals = list(map(sum,zip(*ranks)))
    order = sorted(SLOTS,key=lambda i:-totals[i])
    weights = [1+(x+96000)//192000 for x in totals]
    train = []
    for group in data['cal']:
        for answers,grades,_ in group:
            (s,_,c,*_),x = evidence(answers,order,weights)
            if c!=s:
                train.append((x,reward(grades[c]-grades[s]),len(group)))
    models = [fit(train,n) for n in (5,17)]
    assert load('policy.json')==dict(order=order,weights=weights,examples=len(train),
                                    lean=list(map(quant,models[0])),complete=list(map(quant,models[1])))
    choices = {view:{} for view in VIEWS}
    with (HERE/'choices.csv').open(newline='') as f:
        observed = csv.reader(f)
        assert next(observed)==['view','group','item',*ARMS,'votes','benefit']
        for view in VIEWS:
            for g,group in enumerate(data[view]):
                for j,(answers,_,_) in enumerate(group):
                    slots,x = evidence(answers,order,weights)
                    s,_,c = slots[:3]
                    predictions = [quant(fsum(a*b for a,b in zip(x,model))) if s!=c else 0
                                   for model in models]
                    slots.extend(c if p>0 else s for p in predictions)
                    expected = list(map(str,[view,g,j,*slots,*predictions]))
                    assert next(observed)==expected,expected
                    choices[view][g,j] = dict(zip(ARMS,slots,strict=True))
        assert next(observed,None) is None
    assert all(len(rows)==552 for rows in choices.values())
    print('Verified both Cholesky fits and all 1,104 decisions before grading.')
    return data,choices


def interval(groups,critical=1.97):
    xs = [mean(g) for g in groups]
    assert len(xs)==397
    delta = mean(xs)
    radius = critical*stdev(xs)/sqrt(len(xs))
    return dict(delta=delta,lower=delta-radius,upper=delta+radius,
                micro=mean(v for g in groups for v in g))


def evaluate(view,groups,choices,writer):
    values = {a:[[] for _ in groups] for a in ARMS}
    risks = [[[] for _ in groups] for _ in SLOTS]
    table = {a:Counter() for a in ARMS}
    counts = {a:[0]*5 for a in ARMS}
    gates = {k:Counter() for k in ('accept','veto','same')}
    impact = {k:[[] for _ in groups] for k in gates}
    for (g,j),row in choices.items():
        responses,grades,lengths = groups[g][j]
        assert all(0<=x<=1000000 for x in grades)
        s,c,a = row['S'],row['C'],row['A']
        assert a in (s,c)
        event = 'same' if s==c else 'accept' if a==c else 'veto'
        delta = grades[c]-grades[s]
        gross = reward(delta)
        gates[event].update(n=1,up=int(delta>0),down=int(delta<0),tie=int(delta==0),
                            gross=gross,unknown=int(responses[c]['unknown']),
                            echo=int(responses[c]['echo']),span=int(responses[c]['span']))
        for k in gates:
            impact[k][g].append(gross if event==k else 0)
        for name,i in row.items():
            d = grades[i]-grades[s]
            fee = 0 if name=='S' else 4.5
            u = reward(d)-fee
            values[name][g].append(u)
            counts[name][i] += 1
            table[name].update(score=grades[i],up=int(d>0),down=int(d<0),changes=int(i!=s),
                               fee=fee,gross=reward(d),reads=1 if name=='S' else 5,
                               bytes=lengths[s] if name=='S' else sum(lengths))
        for i in SLOTS:
            risks[i][g].append(reward(grades[a]-grades[i])-4.5)
        assert abs(values['A'][g][-1]-values['C'][g][-1]+impact['veto'][g][-1])<1e-8
        assert abs(values['A'][g][-1]+4.5-impact['accept'][g][-1])<1e-8
        writer.writerow([view,g,j,event,delta,*[grades[i] for i in row.values()]])
    result = {}
    for name,r in table.items():
        result[name] = dict(f1=r['score']/5520000,chosen=counts[name],reads=r['reads'],
                            bytes=r['bytes'],up=r['up'],down=r['down'],changes=r['changes'],
                            micro_gross=r['gross']/552,fee=r['fee']/552,
                            micro=mean(x for block in values[name] for x in block),
                            net=mean(mean(block) for block in values[name]))
    tests = {}
    for arm in 'CSLFJMZ':
        paired = [[x-y for x,y in zip(a,b,strict=True)]
                  for a,b in zip(values['A'],values[arm],strict=True)]
        tests[arm] = interval(paired)
    def passes(k):
        return tests[k]['lower']>10 and tests[k]['micro']>0
    joint = passes('C') and passes('S')
    testing = view=='raw' and joint
    for name,stats in tests.items():
        if view!='raw' or name=='Z':
            stats['status']='descriptive'
        elif name in 'CS':
            stats['status']='joint-pass' if joint else 'joint-stop'
        else:
            stats['status']=('pass' if passes(name) else 'stop') if testing else 'descriptive'
            testing = testing and passes(name)
    for k in gates:
        gates[k]['contribution'] = mean(mean(block) for block in impact[k])
    risk = [interval(xs,2.60) for xs in risks]
    return dict(arms=result,events=gates,tests=tests,risk=risk,
                protected=all(x['lower']>=-10 for x in risk) if view=='raw' else None)


def rounded(x):
    if isinstance(x,dict):
        return {k:rounded(v) for k,v in x.items()}
    if isinstance(x,list):
        return [rounded(v) for v in x]
    return round(x,6) if isinstance(x,float) else x


def emit(name,text):
    path = HERE/name
    if sys.argv[1:]==['--write']:
        with path.open('x',encoding='ascii',newline='\n') as f:
            f.write(text)
    else:
        assert len(sys.argv)==1 and path.read_text(encoding='ascii')==text,name


if __name__=='__main__':
    data,policies = verify()
    stream = io.StringIO()
    writer = csv.writer(stream,lineterminator='\n')
    writer.writerow(['view','group','item','event','proposal_minus_anchor',*ARMS])
    result = rounded({v:evaluate(v,data[v],policies[v],writer) for v in VIEWS})
    emit('grades.csv',stream.getvalue())
    emit('summary.json',json.dumps(result,indent=2)+'\n')
    print('Verified decomposition for both views.',[result['raw']['tests'][k] for k in 'CS'])
