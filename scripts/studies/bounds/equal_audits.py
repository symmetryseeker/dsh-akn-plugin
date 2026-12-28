"""Exploratory sensitivity on the same archive, outside the primary tests.
Run alongside panel.csv. Pass --ledger to also save individual choices.
"""
import csv
import sys
import json
from pathlib import Path
from random import Random
from statistics import mean

HERE = Path(__file__).resolve().parent
source = HERE / "panel.csv"
with source.open(encoding='utf-8') as f:
    _, *data = csv.reader(f)
assert [r[0] for r in data] == ['history']*148 + ['test']*152
train = [tuple(map(int,r[4:])) for r in data[:148]]
test = [tuple(map(int,r[4:])) for r in data[148:]]
K, N, M, RUNS = 11, 148, 14, 1000
ids = range(K)
modes = ['directed','reciprocal','common']
edges = [(i,j) for i in ids for j in ids if i != j]
def value(x,y):
    return (0 if x == y else 100 if y else -150) - 1

profits = {(i,j):[value(r[i],r[j]) for r in train] for i,j in edges}
score = {(i,j):sum(value(r[i],r[j]) for r in test) for i,j in edges}
rng = Random(3032)


def simulate(trial):
    # Draw each directed sample once, then share one exogenous draw per pair or all pairs.
    samples = {e:rng.sample(range(N),M) for e in edges}
    for mode in modes:
        used = set()
        def estimate(i,j):
            if i==j:
                return 0
            key = (i,j) if mode=='directed' else (min(i,j),max(i,j)) if mode=='reciprocal' else (0,1)
            sample = samples[key]
            used.update(sample)
            return sum(profits[i,j][t] for t in sample)
        action = [max(ids,key=lambda j:(estimate(i,j),j==i,-j)) for i in ids]
        reciprocal = sum(action[j]==i for i,j in enumerate(action) if j>i)
        nonterminal = sum(action[j]!=j for j in action)
        loops = set()
        for i in ids:
            path = []
            while i not in path:
                path.append(i)
                i = action[i]
            cycle = path[path.index(i):]
            if len(cycle)>1:
                loops.add(tuple(sorted(cycle)))
        if mode!='directed':
            assert not reciprocal
        if mode=='common':
            assert nonterminal==0 and len(used)==M
        total = sum(score.get((i,j),0) for i,j in enumerate(action))
        assert total == sum(value(r[i],r[j]) for r in test for i,j in enumerate(action) if i!=j)
        yield [trial,mode,len(used),int(reciprocal>0),int(bool(loops)),nonterminal,total/100,*action]


rows = [row for trial in range(RUNS) for row in simulate(trial)]

if '--ledger' in sys.argv:
    with (HERE/'equal_audits.csv').open('w',encoding='utf-8',newline='') as out:
        writer = csv.writer(out,lineterminator='\n')
        writer.writerow(['draw','mode','unique_issues','two_cycle','any_cycle','nonterminal','V',
                         *[f'choice_{i}' for i in ids]])
        writer.writerows(rows)
report = dict(seed=3032, repeats=RUNS, samplePerEdge=M, historicalReads=M*len(edges))
for mode in modes:
    subset=[r for r in rows if r[1]==mode]
    scores=sorted(r[6] for r in subset)
    report[mode]=dict(uniqueIssues=mean(r[2] for r in subset),
                      twoCycle=sum(r[3] for r in subset), anyCycle=sum(r[4] for r in subset),
                      negative=sum(v<0 for v in scores), meanV=round(mean(scores),5),
                      meanWorstFivePercent=round(mean(scores[:RUNS//20]),5),
                      percentiles=[scores[k] for k in (24,499,974)])
(HERE/'equal_audits.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8',newline='\n')
print(report)
