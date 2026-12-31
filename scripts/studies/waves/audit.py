"""Recompute every earliest stop, maximal safe wave and registered cost scenario."""
import csv
import itertools
import json
import math
import sys
from collections import Counter
from functools import cache
from prepare import HERE, check, digest, dump, sha


def weights(records):
    counts = Counter()
    for votes, tiers, gold in itertools.chain.from_iterable(records):
        for i in range(5):
            counts[i,(tiers>>i)%2,(votes>>i)%2 == gold] += 1
    return [[round(1e6*max(0,math.log((1+counts[i,t,True])/(1+counts[i,t,False]))))
             for t in range(2)] for i in range(5)]


def evaluator(table, receiver):
    slots = sorted((i for i in range(5) if i != receiver), key=lambda i: (-max(table[i]),i))
    # Lead is local score plus the protection margin minus the opposing score.
    # Search both answers and both tiers instead of simulating an eventual winner.
    @cache
    def distance(offset, lead):
        remaining = sum(max(table[i]) for i in slots[offset:])
        if lead >= remaining or lead < -remaining:
            return 0
        return 1 + min(distance(offset+1,lead+sign*w)
                       for sign in (-1,1) for w in table[slots[offset]])

    def decide(votes,tiers,full_audit):
        def vote(i):
            return (votes>>i)%2

        def weight(i):
            return table[i][(tiers>>i)%2]

        own = vote(receiver)
        lead = weight(receiver) + 405465
        waves = []
        n = 0
        while n < 4:
            count = 4 if full_audit else distance(n,lead)
            if count == 0:
                break
            wave = tuple(slots[n:n+count])
            check(len(wave) == count, 'oversized wave')
            # The batch was completely specified before inspecting these answers.
            for j in wave:
                lead += weight(j) if vote(j) == own else -weight(j)
            waves.append(wave)
            n += count
        reference = sum(weight(i) if vote(i) == own else -weight(i) for i in range(5)) + 405465
        check((reference>=0) == (lead>=0), 'incorrect choice')
        return tuple(waves), own if lead>=0 else 1-own
    return decide


def reconcile():
    lock = json.loads((HERE/'inputs.json').read_text())
    for path, expected in lock['files'].items():
        check(sha((HERE/path).read_text(encoding='utf8').encode())==expected, 'source mismatch')
    data = json.loads((HERE/'panels.json').read_text())
    check(digest(data)=='b6a0b77b172c237d465fa5db748508dc3376f24542de7fbe206904dfc3faa62a','changed panels')
    for split, groups in data.items():
        check([len(g) for g in groups]==lock['groups'][split]['sizes'],'changed group')
        for v,b,y in itertools.chain.from_iterable(groups):
            check(0<=v<32 and v%2==0 and 0<=b<32 and y in (0,1),'invalid row')
    table = weights(data['train'])
    engines = [evaluator(table,i) for i in range(5)]
    by_model = [Counter() for _ in engines]
    shapes = Counter()
    reads_from = Counter()
    union = 0
    with (HERE/'traces.csv').open(newline='') as f:
        rows = list(csv.DictReader(f))
    check(len(rows)==4375,'invalid trace count')
    t = 0
    for g,group in enumerate(data['test']):
        for votes, tiers, _ in group:
            audit = t%4 == 0
            fetched = set()
            for i,choose in enumerate(engines):
                batches, answer = choose(votes, tiers, audit)
                order = tuple(itertools.chain.from_iterable(batches))
                encoded = [''.join(map(str,b)) for b in batches]
                expected = dict(group=str(g),index=str(t),receiver=str(i),audit=str(int(audit)),
                                serial=''.join(encoded),waves='|'.join(encoded),decision=str(answer))
                check(rows[5*t+i]==expected,f'decision or batch disagreement at {t}/{i}')
                check(not audit or (len(batches)==1 and len(order)==4),'partial audit')
                all_peers = tuple(j for j in range(5) if j!=i)
                full = (all_peers,)
                serial = full if audit else tuple((j,) for j in order)
                check(len(batches)<=len(serial),'extra round')
                shapes[full,serial,batches] += 1
                reads_from.update(order)
                fetched.update(order)
                by_model[i].update(n=1,audits=int(audit),P_reads=4,reads=len(order),P=1,S=len(serial),B=len(batches))
                by_model[i]['read'+str(len(order))] += 1
                by_model[i]['wave'+str(len(batches))] += 1
            union += len(fetched)
            t += 1
    check(t==875,'incomplete ledger')
    return table, by_model, shapes, [reads_from[i] for i in range(5)], union


def scenarios(shapes, sent):
    vectors = list(itertools.product((1,4),repeat=5))
    prices, times = [], []
    for v in vectors:
        prices.append((3500*sum(v),sum(n*p for n,p in zip(sent,v))))
        def latency(waves):
            return sum(max(v[j] for j in wave) for wave in waves)
        times.append(tuple(sum(num*latency(choice[policy]) for choice,num in shapes.items())
                           for policy in range(3)))
    diffs = {'P':[], 'S':[]}
    for (full, reduced), (p,s,b) in itertools.product(prices,times):
        check(b<=s,'batch slower than serial under additive waits')
        # Integral quarter-units. Positive values favor B.
        diffs['P'].append(4*(full-reduced)+p-b)
        diffs['S'].append(s-b)
    def describe(xs):
        return dict(min=min(xs)/4,max=max(xs)/4,positive=sum(x>0 for x in xs),
                    zero=xs.count(0),negative=sum(x<0 for x in xs))
    return {ref:describe(xs) for ref,xs in diffs.items()}


def results():
    table, by_model, shapes, sent, union = reconcile()
    totals = Counter()
    for counts in by_model:
        totals.update(counts)
    check(totals['n']==4375 and totals['audits']==1095 and totals['reads']==sum(sent),'wrong totals')
    for r in by_model+[totals]:
        r['read_saving_pct'] = round(100*(1-r['reads']/r['P_reads']),6)
        r['round_saving_pct'] = round(100*(1-r['B']/r['S']),6)
    extra = totals['B']-totals['P']
    return dict(weights=table, models=list(map(dict,by_model)), totals=dict(totals),
                primary_pass=5*totals['B']<=4*totals['S'],
                read_target=10*totals['reads']<=9*totals['P_reads'], sent=sent, union=union,
                union_saving_pct=round(100*(1-union/4375),6), grid=scenarios(shapes,sent),
                break_even=round((totals['P_reads']-totals['reads'])/extra,6) if extra>0 else None)


if __name__ == '__main__':
    result = results()
    path = HERE/'summary.json'
    if sys.argv[1:]==['--write']:
        dump(path,result)
    else:
        check(len(sys.argv)==1 and result==json.loads(path.read_text()),'summary mismatch')
    for r in result.pop('models'):
        print(r['reads'],r['S'],r['B'],r['round_saving_pct'],r['read_saving_pct'])
    print(result)
