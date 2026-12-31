"""Independent inequality audit of every prefix and decision in the archived H replay."""
import csv
import hashlib
import json
import math
import sys
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parent/'judgments'
MARGIN = 405465


def check(condition, message):
    if not condition:
        raise ValueError(message)


def digest(data):
    return hashlib.sha256(data.encode('utf8')).hexdigest()


def records(path):
    with path.open(encoding='utf8', newline='') as stream:
        return list(csv.DictReader(stream))


def build_weights(calibration):
    counts = Counter()
    for _, ballot, mask, _, label in calibration:
        for i, choice in enumerate(ballot):
            counts[i, (mask >> i) & 1, choice == label] += 1
    return {k: [[math.floor(0.5 + 1e6*max(0, math.log((k-1)*(1+counts[i,t,True]) /
                                                      (1+counts[i,t,False]))))
                 for t in (0,1)] for i in range(5)] for k in range(2,11)}


def certified(local, k, scores, priority, remaining, bounds):
    # Unlike TypeScript, compare lower and upper scores directly. No enumeration
    # of extreme completions or inspection of unqueried agreement IDs.
    reserve = sum(bounds[i] for i in remaining)
    earliest = min(remaining, default=5)
    rivals = [c for c in scores if c != local]
    local_line = scores[local] + MARGIN
    if max((scores[c] for c in rivals), default=0) + reserve <= local_line:
        return local
    for c in rivals:
        # A change requires a strict lead over the protected local ballot.
        if scores[c] <= local_line + reserve:
            continue
        if len(scores) < k and scores[c] <= reserve:
            continue
        safe = True
        for other in rivals:
            if other == c:
                continue
            gap = scores[c] - scores[other] - reserve
            if gap < 0 or (gap == 0 and priority[c] > min(priority[other], earliest)):
                safe = False
        if safe:
            return c
    return None


def evaluate(row, i, order, audit, weights):
    k, votes, mask, _, _ = row
    profile = weights[k]
    bounds = list(map(max, profile))
    slots = [j for j in range(5) if i != j]
    if order == 'max_weight':
        slots.sort(key=lambda j: (-bounds[j], j))
    local = votes[i]
    scores, priority = Counter(), {}
    path = []
    result = None
    for j in [i] + slots:
        answer = votes[j]
        priority[answer] = min(j, priority.get(answer, 5))
        scores[answer] += profile[j][(mask >> j) & 1]
        if j != i:
            path.append(j)
        if not audit or len(path) == 4:
            result = certified(local,k,scores,priority,slots[len(path):],bounds)
            if result is not None:
                break
    # Independent full H reference after both stop time and answer are fixed.
    full = Counter()
    for slot, c in enumerate(votes):
        full[c] += profile[slot][(mask>>slot)&1]
    high = max(full.values())
    target = local if full[local]+MARGIN >= high else next(c for c in votes if full[c] == high)
    check(result == target and (not audit or len(path) == 4), 'inexact or incomplete decision')
    return result, path


def audit():
    for name, expected in json.loads((HERE/'inputs.json').read_text()).items():
        check(digest((HERE/name).read_text(encoding='utf8')) == expected, 'changed registration')
    data = json.loads((SOURCE/'partitions.json').read_text())
    weights = build_weights(data['calibration'])
    full_paths = {(r['source'],int(r['receiver'])): r['choices_sha256']
                  for r in records(SOURCE/'pools.csv') if r['arm'] == 'H'}
    exported = records(HERE/'reads.csv')
    lookup = {(r['source'],r['order'],int(r['receiver'])):r for r in exported}
    check(len(exported) == len(lookup) == 350 and len(full_paths) == 175, 'count drift')
    summary = {}
    for order in ('max_weight','roster'):
        total, models, rates = Counter(), [Counter() for _ in range(5)], {}
        for src, stream in data['heldout'].items():
            n = len(stream)
            used = [set() for _ in stream]
            counts = []
            for i in range(5):
                actions = [evaluate(row,i,order,t%4 == 0,weights) for t,row in enumerate(stream)]
                answers = digest(''.join(str(answer) for answer,_ in actions))
                check(answers == full_paths[src,i], 'archived H decision changed')
                traces = ''
                for t, (_, path) in enumerate(actions):
                    used[t].update(path)
                    traces += ''.join(map(str,path))+'|'
                hist = Counter(len(path) for _,path in actions)
                stats = Counter(n=n,full_audit=(n+3)//4,reads=sum(j*hist[j] for j in range(5)),
                                **{'r'+str(j):hist[j] for j in range(5)})
                counts.append((stats,answers,digest(traces)))
            union = sum(map(len,used))
            total['unique_union'] += union
            rates[src] = round(100*(1-sum(c['reads'] for c,_,_ in counts)/(20*n)),6)
            for i,(stats,answers,traces) in enumerate(counts):
                expected = dict(source=src,order=order,receiver=str(i),choices_sha256=answers,
                                requests_sha256=traces,unique_union=str(union))
                expected.update({k:str(v) for k,v in stats.items()})
                check(expected == lookup[src,order,i], 'earliest stop or accounting mismatch')
                total.update(stats)
                models[i].update(stats)
        check(total['n'] == 25245 and total['full_audit'] == 6375, 'window count')
        for counts in [total]+models:
            counts['saved'] = 4*counts['n'] - counts['reads']
            counts['pct'] = round(25*counts['saved']/counts['n'],6)
            counts['break_even'] = round(counts['saved']/counts['n'],6)
        total['union_saved'] = total['n']-total['unique_union']
        total['union_pct'] = round(100*total['union_saved']/total['n'],6)
        summary[order] = dict(totals=dict(total), models=list(map(dict,models)), by_source_pct=rates)
    summary['pass'] = summary['max_weight']['totals']['saved']*10 >= 100980
    return summary


if __name__ == '__main__':
    data = audit()
    target = HERE/'summary.json'
    if sys.argv[1:] == ['--write']:
        with target.open('x',encoding='ascii') as f:
            f.write(json.dumps(data,sort_keys=True,indent=2)+'\n')
    else:
        check(len(sys.argv) == 1 and json.loads(target.read_text()) == data, 'summary drift')
    for order in ('max_weight','roster'):
        print(order,data[order]['totals'])
        rates = data[order]['by_source_pct']
        print('source range',min(rates.values()),max(rates.values()))
        print('receivers',[(r['reads'],r['pct']) for r in data[order]['models']])
    print('Primary target met:', data['pass'])
