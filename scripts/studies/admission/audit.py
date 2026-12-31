"""Independent reconstruction from anonymous archived decisions. Standard library only."""
import csv
import hashlib
import io
import json
import math
from collections import Counter
from pathlib import Path
from statistics import mean, stdev
import sys

BASE = Path(__file__).resolve().parent
ARMS = 'LSVWPA'


def micro(x):
    return math.floor(x*1_000_000+0.5)


def utility(local, answer, gold, reads):
    changed = int(local!=answer)
    gain = changed*int(answer==gold)
    loss = changed*int(local==gold)
    before = 1000*gain-1500*loss-changed
    return Counter(n=1,correct=int(answer==gold),gain=gain,loss=loss,changed=changed,
                   reads=reads, silent=int(reads==0),before=before,net=before-1.125*reads)


def choose(pairs, receiver, margin=405465):
    own = pairs[receiver][0]
    tally, first = Counter(), {}
    for i,(choice,w) in pairs.items():
        tally[choice] += w
        first[choice] = min(first.get(choice,i),i)
    best = max(tally, key=lambda x:(tally[x],-first[x]))
    return own if tally[best]<=tally[own]+margin else best


def weighted(votes, i, weights):
    known = {i:(votes[i],weights[i] if votes[i]>=0 else 0)}
    pending = sorted((j for j in range(5) if i!=j),key=lambda j:(-weights[j],j))
    path = ''
    while pending:
        # Assign the maximum remaining weight to each existing group or a fresh
        # group. The unknown symbol 9 stands for any previously unseen answer.
        labels = {c for c,_ in known.values()}
        outcomes = {choose({**known,**{j:(alt,weights[j]) for j in pending}},i)
                    for alt in labels | {9}}
        if len(outcomes)==1 and 9 not in outcomes:
            break
        j = pending.pop(0)
        known[j] = (votes[j],weights[j] if votes[j]>=0 else 0)
        path += str(j)
    answer = choose(known,i)
    complete = {j:(v,weights[j] if v>=0 else 0) for j,v in enumerate(votes)}
    assert answer==choose(complete,i)
    return answer,path


def calibrate(data):
    fit = [row for block in data['fit'] for row in block]
    train = fit + [row for block in data['gate'] for row in block]
    def hits(rows,i):
        return sum(votes[i]==gold for votes,gold,_ in rows)
    good = [hits(fit,i) for i in range(5)]
    correct = [hits(train,i) for i in range(5)]
    anchor = correct.index(max(correct))
    weights = [micro(max(0,math.log(3*(h+1)/(len(fit)-h+1)))) for h in good]
    validation = []
    for i in range(5):
        nets = []
        for block in data['gate']:
            rows = []
            for votes,gold,_ in block:
                answer,path = weighted(votes,i,weights)
                rows.append(utility(votes[i],answer,gold,len(path))['net'])
            nets.append(mean(rows))
        mu = mean(nets)
        se = stdev(nets)/math.sqrt(len(nets))
        low = mu-1.645*se
        validation.append([len(nets),micro(mu),micro(se),micro(low),low>0])
    assert json.loads((BASE/'calibration.json').read_text()) == dict(
        anchor=anchor,correct=correct,weights=weights,validation=validation)
    return anchor,weights,[row[-1] for row in validation]


def verify(data, lines):
    anchor,weights,admit = calibrate(data)
    results = []
    for g,block in enumerate(data['test']):
        stats = [{a:Counter() for a in ARMS} for _ in range(5)]
        for t,(v,gold,archived) in enumerate(block):
            assert all(y==-2 or y in v and y>=0 for y in [gold,archived])
            for i,own in enumerate(v):
                local = (own,'')
                single = (v[anchor] if v[anchor]>=0 else own,'' if i==anchor else str(anchor))
                majority = choose({j:(x,int(x>=0)) for j,x in enumerate(v)},i,0)
                normal = weighted(v,i,weights)
                choices = dict(L=local,S=single,V=(majority,''.join(str(j) for j in range(5) if j!=i)),
                               W=normal,P=local if i==anchor else normal,A=normal if admit[i] else local)
                for arm,(answer,path) in choices.items():
                    assert next(lines)==[str(g),str(t),str(i),arm,str(answer),path],(g,t,i,arm)
                    counters = utility(own,answer,gold,len(path))
                    alt = utility(own,answer,archived,len(path))
                    counters.update(helm_correct=alt['correct'],helm_net=alt['net'])
                    stats[i][arm].update(counters)
        results.append(stats)
    assert next(lines,None) is None
    return results


def total(rows):
    out = Counter()
    for row in rows:
        out.update(row)
    return out


def describe(rows):
    r = total(rows)
    def average(key):
        return mean(x[key]/x['n'] for x in rows)
    return dict(**r,macro_net=average('net'),macro_before=average('before'),
                macro_pct=100*average('correct'),micro_net=r['net']/r['n'],
                micro_pct=100*r['correct']/r['n'],helm_pct=100*r['helm_correct']/r['n'],
                helm_macro_net=average('helm_net'))


def compare(x,y,critical=1.965,field='net'):
    d = [(a[field]-b[field])/a['n'] for a,b in zip(x,y)]
    n = len(d)
    assert n==590
    mu,rad = mean(d),critical*stdev(d)/math.sqrt(n)
    micro_delta = (total(x)[field]-total(y)[field])/total(x)['n']
    leave = [(sum(d)-z)/(n-1) for z in d]
    return dict(mean=mu,lower=mu-rad,upper=mu+rad,micro=micro_delta,
                leave_one_out=[min(leave),max(leave)],wins=sum(v>0 for v in d),
                ties=d.count(0),losses=sum(v<0 for v in d))


def analyze(groups):
    joined = {a:[total(agent[a] for agent in group) for group in groups] for a in ARMS}
    summary = {a:describe(x) for a,x in joined.items()}
    assert all(s['n']==3070 for s in summary.values())
    population = [{a:describe([g[i][a] for g in groups]) for a in ARMS} for i in range(5)]
    effects = {}
    chain = True
    for b in 'SLWP':
        c = compare(joined['A'],joined[b])
        ok = c['lower']>10 and c['micro']>0
        c['status'] = ('pass' if ok else 'stop') if chain else 'descriptive'
        chain = chain and ok
        c['helm'] = compare(joined['A'],joined[b],field='helm_net')
        effects[b] = c
    risk = [compare([g[i]['A'] for g in groups],[g[i]['L'] for g in groups],2.59) for i in range(5)]
    return dict(arms=summary,receivers=population,contrasts=effects,risk=risk,
                below_limit=sum(r['mean'] < -10 for r in risk),protected=all(r['lower']>=-10 for r in risk))


def rounded(o):
    if isinstance(o,dict):
        return {k:rounded(v) for k,v in o.items()}
    if isinstance(o,list):
        return [rounded(v) for v in o]
    return round(o,6) if isinstance(o,float) else o


def emit(name,value):
    target = BASE/name
    if sys.argv[1:]==['--write']:
        with target.open('x',encoding='ascii',newline='\n') as out:
            out.write(value)
    else:
        assert len(sys.argv)==1 and target.read_text(encoding='ascii')==value, name


if __name__=='__main__':
    lock = json.loads((BASE/'inputs.json').read_text())
    for p,h in lock['files'].items():
        assert hashlib.sha256((BASE/p).read_text(encoding='utf8').encode()).hexdigest()==h
    data = json.loads((BASE/'panels.json').read_text())
    for split,blocks in data.items():
        assert list(map(len,blocks))==lock['splits'][split]['sizes']
    with (BASE/'decisions.csv').open(newline='') as f:
        reader = csv.reader(f)
        assert next(reader)=='group item receiver arm answer path'.split()
        groups = verify(data,reader)
    report = rounded(analyze(groups))
    out = io.StringIO()
    writer = csv.writer(out,lineterminator='\n')
    fields = list(groups[0][0]['L'])
    writer.writerow(['group','receiver','arm',*fields])
    for g,block in enumerate(groups):
        for i,row in enumerate(block):
            for a,values in row.items():
                assert values['correct']==row['L']['correct']+values['gain']-values['loss']
                writer.writerow([g,i,a,*(values[k] for k in fields)])
    emit('groups.csv',out.getvalue())
    emit('summary.json',json.dumps(report,indent=2)+'\n')
    print('Verified 18,420 decisions and paths.',report['contrasts']['S'],report['protected'])
