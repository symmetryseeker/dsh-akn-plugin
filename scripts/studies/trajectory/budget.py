"""Verify budget balance by direct enumeration of every allowed draw."""
from collections import Counter
from itertools import combinations, product
import json

from archive import HERE, DOMAINS, MODELS, FIELDS, HELD

lock = json.loads((HERE/'lock.json').read_bytes())
resources = json.loads((HERE/'resources.json').read_bytes())
output = json.loads((HERE/'summary.json').read_bytes())
banks = [list(range(4*m,4*m+4)) for m in range(3)]
network = {a:Counter() for a in 'DPB'}
for m,name in enumerate(MODELS):
    result = output['perTask'][name]
    bank = banks[m]
    partners = [b for j,b in enumerate(banks) if j!=m]
    draws = [[*pair,x,y] for pair,x,y in product(combinations(bank,2),*partners)]
    assert len(draws)==96
    for arm in 'DPB':
        costs = Counter()
        for i,domain in enumerate(DOMAINS):
            delegate = max(range(3),key=lambda k:lock['history'][i][k]['wins'])
            windows = {'D':draws,'P':[bank]*96,'B':[banks[delegate]]*96}[arm]
            counts = Counter(x for ids in windows for x in ids)
            for other,totals in enumerate(resources[domain]):
                multiplicities = {counts[x] for x in banks[other]}
                assert len(multiplicities)==1
                factor = multiplicities.pop()
                for metric in FIELDS:
                    costs[metric] += totals[metric]*factor
        network[arm].update(costs)
        for metric in FIELDS:
            assert round(costs[metric]/(96*sum(HELD)),4)==result[arm][metric]
assert network['D']==network['P']
print('Verified all recorded resource categories and aggregate exposure balance')
